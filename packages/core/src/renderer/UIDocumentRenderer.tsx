import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { UIDLDocument } from "../types";
import type { RenderOptions } from "./renderDocument";
import {
  hostActionContext,
  resolveDocumentView,
  withThemeCssVariables,
  withDocumentLayout,
  withRuntimeMessages,
} from "./renderDocument";
import { renderNode } from "./RenderNode";
import {
  useDocumentRuntime,
  useDocumentStateStore,
  useStoreState,
  type DialogRequest,
  type SnackbarRequest,
} from "./useDocumentRuntime";
import { DocumentErrorBoundary, DocumentErrorFallback } from "./DocumentErrorBoundary";
import {
  RenderFindings,
  actionFailureReport,
  tellHost,
  type DocumentErrorHandler,
  type DocumentErrorReport,
} from "./documentErrors";
import { Dialog, Snackbar } from "../components/primitives";
import { runDataSources, serializeResolvedQueries, queryDataSourceEntries } from "../state/dataSources";
import type { Query, QueryResult } from "../data/types";

export interface UIDocumentRendererProps extends RenderOptions {
  document: UIDLDocument;
  /**
   * Told when the document fails while it renders: a widget that throws, or a document whose
   * version this runtime cannot render. The fallback is on screen by then, and the report
   * says `fatal: true`.
   *
   * Told as well, after the commit and with `fatal: false`, about a node the runtime cannot
   * render while the rest of the document is shown: a type the registry does not hold, a
   * `componentId` without a definition or in a circle of definitions, a custom component the
   * host has not registered.
   *
   * Both are told once per failure for as long as the host passes a document with the same
   * `id`, and again after a retry.
   *
   * Told as well, with `fatal: false` and `source: "action"`, every time an action fails when
   * it runs: an action of no known kind, a state path a document may not write, in an action
   * an event runs or in the `onSuccess` or `onError` of one that has settled. What the host's
   * handler rejects in a `mutate`, `command`, `download`, `query` or `api` is not told here.
   * It is answered on the event bus, in the state paths the action names and by the `onError`
   * action of the document.
   *
   * What this function throws is not passed on.
   */
  onError?: DocumentErrorHandler;
  /**
   * What is shown in place of a document that failed while it rendered: a node, or a function
   * of the report of that failure and of `retry`, which renders the document again. `null`
   * shows nothing.
   * Unset shows the runtime's own message (`documentError` in the runtime messages).
   *
   * A host with an error boundary of its own hands the failure on by throwing `report.cause`
   * from this function.
   */
  errorFallback?: ReactNode | ((report: DocumentErrorReport, retry: () => void) => ReactNode);
}

/**
 * The stateful counterpart to `renderUIDocument`: a real component that listens to the
 * document's event bus for its whole lifetime, so `showDialog`/`showSnackbar` actions actually
 * render something instead of firing an event nobody listens to. Use this (not the plain
 * `renderUIDocument` function) whenever a document's actions may include `showDialog` or
 * `showSnackbar`.
 *
 * The event bus and the action interpreter are kept for as long as the component is mounted
 * (see `useDocumentRuntime`). To start a document over, mount it again with another `key`.
 *
 * Without a `stateStore` from the host the document keeps its own state, which starts from
 * `document.state` (see `useDocumentStateStore`).
 *
 * A document that throws while it renders does not take the page around it down: `errorFallback`
 * takes its place and `onError` is told (see `DocumentErrorBoundary`). The document starts
 * over when it is tried again, and so does the state it kept for itself. Another document
 * the host passes is tried on its own.
 */
export function UIDocumentRenderer(props: UIDocumentRendererProps) {
  const { document, onError, errorFallback, locale, messages } = props;
  const [findings] = useState(() => new RenderFindings());

  const fallback = (report: DocumentErrorReport, retry: () => void): ReactNode => {
    let shown: ReactNode = <DocumentErrorFallback />;
    if (typeof errorFallback === "function") shown = errorFallback(report, retry);
    else if (errorFallback !== undefined) shown = errorFallback;
    return withRuntimeMessages(shown, { locale, messages });
  };

  return (
    <DocumentErrorBoundary document={document} onError={onError} findings={findings} fallback={fallback}>
      <MountedDocument {...props} findings={findings} />
    </DocumentErrorBoundary>
  );
}

/** The document itself: everything that can throw while it renders is in here or below. */
function MountedDocument({
  document,
  theme,
  stateStore,
  session,
  dataSources,
  dataAdapter,
  dataRefreshToken,
  mutationHandler,
  commandHandler,
  downloadHandler,
  onRouteChange,
  registry,
  customComponents,
  apiAllowlist,
  apiMaxResponseBytes,
  apiMaxConcurrentCalls,
  locale,
  messages,
  onError,
  findings,
}: UIDocumentRendererProps & { findings: RenderFindings }) {
  // A pass starts here. What it cannot render is noted from now on, and told after the commit.
  findings.begin(document.id);

  const store = useDocumentStateStore(document, stateStore);

  // Re-render when the document state store changes, so `state.*` bindings (e.g. an overlay's
  // `open: { "$bind": "state.overlays.x" }` closed by an onClose setState action) stay live.
  const storeState = useStoreState(store);

  // Drives "$query" dataSources (see state/dataSources.ts): re-resolves each entry's $bind
  // params on every state change and only actually refetches the ones whose *resolved* query
  // changed — an unrelated state mutation (opening a Dialog, say) must not abort an in-flight
  // fetch or refire a query whose filters/sort/page didn't move. The subscription is set up once
  // per (adapter, store, dataSources, session) identity, not per stateVersion tick, precisely so
  // an in-flight request only gets aborted when *this* effect decides to supersede it.
  const lastResolvedQueriesRef = useRef<Record<string, string>>({});
  const dataFetchAbortRef = useRef<AbortController | null>(null);

  const effectiveDataSources = dataSources ?? document.dataSources;

  useEffect(() => {
    if (!dataAdapter || !effectiveDataSources) return;

    // A host may receive a backend change notification without any query parameter changing.
    // Reset the fingerprints for this effect run so the notification causes one real fetch while
    // ordinary unrelated state mutations retain the existing deduplication behavior.
    lastResolvedQueriesRef.current = {};

    const maybeRefetch = () => {
      const scope = { state: store.getValue() as Record<string, unknown>, session };
      const resolved = serializeResolvedQueries(effectiveDataSources, scope);
      const changed = Object.keys(resolved).some((name) => lastResolvedQueriesRef.current[name] !== resolved[name]);
      if (!changed) return;
      lastResolvedQueriesRef.current = resolved;

      dataFetchAbortRef.current?.abort();
      const controller = new AbortController();
      dataFetchAbortRef.current = controller;
      void runDataSources(effectiveDataSources, { adapter: dataAdapter, stateStore: store, session, signal: controller.signal });
    };

    maybeRefetch();
    const unsubscribe = store.subscribe(maybeRefetch);

    return () => {
      unsubscribe();
      dataFetchAbortRef.current?.abort();
      // The abort above cancels whatever fetch is in flight, so the fingerprint recorded for
      // it no longer describes fetched data — forget it. Otherwise React StrictMode's dev-mode
      // mount/cleanup/remount (or any real effect teardown mid-fetch) leaves the remount
      // comparing against a fingerprint for a request that was killed, sees "unchanged", and
      // skips refetching — the query is then stuck forever on a fetch that never landed. Only
      // an adapter with non-zero latency exposes this: InMemoryAdapter's default 0ms resolves
      // before cleanup can even run.
      lastResolvedQueriesRef.current = {};
    };
  }, [dataAdapter, store, effectiveDataSources, session, dataRefreshToken]);

  // Realtime / streaming subscription support (DataAdapter.subscribe)
  useEffect(() => {
    if (!dataAdapter?.subscribe || !effectiveDataSources) return;

    const unsubs: (() => void)[] = [];

    for (const [name, config] of queryDataSourceEntries(effectiveDataSources)) {
      try {
        const queryDesc = config.$query as Query;
        const unsub = dataAdapter.subscribe(
          queryDesc,
          (incoming) => {
            if (incoming && typeof incoming === "object" && "rows" in incoming) {
              const res = incoming as QueryResult;
              store.setState(`$data.${name}.rows`, res.rows);
              store.setState(`$data.${name}.total`, res.total);
              store.setState(`$data.${name}.status`, "success");
            } else if (Array.isArray(incoming)) {
              store.setState(`$data.${name}.rows`, incoming);
              store.setState(`$data.${name}.total`, incoming.length);
              store.setState(`$data.${name}.status`, "success");
            } else {
              store.setState(`$data.${name}.data`, incoming);
              store.setState(`$data.${name}.status`, "success");
            }
          },
          (err: Error) => {
            store.setState(`$data.${name}.status`, "error");
            store.setState(`$data.${name}.error`, err.message);
          },
        );
        if (typeof unsub === "function") unsubs.push(unsub);
      } catch {
        // Fall back gracefully if subscription not supported for this query
      }
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [dataAdapter, store, effectiveDataSources, session]);

  const view = useMemo(
    () => resolveDocumentView(document, { theme, dataSources: effectiveDataSources }, storeState),
    [document, theme, effectiveDataSources, storeState],
  );

  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  // A new showSnackbar replaces the current one rather than stacking — Snackbar itself is
  // pinned to a single fixed position (bottom-4 left-1/2), so rendering more than one at once
  // would just overlap. Stacking would need Snackbar to support a vertical offset per instance.
  const [snackbar, setSnackbar] = useState<SnackbarRequest | null>(null);

  const interpreter = useDocumentRuntime(
    store,
    hostActionContext(
      { session, dataAdapter, mutationHandler, commandHandler, downloadHandler, apiAllowlist, apiMaxResponseBytes, apiMaxConcurrentCalls },
      view,
    ),
    {
      showDialog: setDialog,
      showSnackbar: setSnackbar,
      onRouteChange,
      onActionError: (report) => tellHost(onError, actionFailureReport(report)),
    },
  );

  const rendered = renderNode(document.root, {
    theme: view.theme,
    state: view.stateSnapshot,
    session,
    data: view.data,
    actionInterpreter: interpreter,
    registry,
    definitions: document.definitions,
    customComponents,
    noteFailure: onError ? findings.note : undefined,
  });

  // After every commit, and not while the pass runs: the host may keep a report in its state.
  useEffect(() => {
    findings.tell(onError);
  });

  const themed = withThemeCssVariables(rendered, view.theme);
  const layoutWrapped = withDocumentLayout(themed, document.layout);

  return withRuntimeMessages(
    <>
      {layoutWrapped}
      <Dialog
        open={dialog !== null}
        title={dialog?.title}
        content={dialog?.content}
        onClose={() => setDialog(null)}
      />
      <Snackbar
        message={snackbar?.message}
        duration={snackbar?.duration}
        onClose={() => setSnackbar(null)}
      />
    </>,
    { locale, messages },
  );
}
