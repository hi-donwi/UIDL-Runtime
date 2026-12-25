import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { UIDLDocument } from "../types";
import type { RenderOptions } from "./renderDocument";
import {
  dataScopeOf,
  hostActionContext,
  resolveDocumentView,
  rootThemingOf,
  withDocumentLayout,
  withRuntimeMessages,
} from "./renderDocument";
import { DocumentTree, type LiveDocument } from "./DocumentNode";
import { assertRenderedNodeCount, repeatsOverParam } from "./renderedNodes";
import {
  useDocumentRuntime,
  useDocumentStateStore,
  useStoreState,
  type DialogRequest,
  type SnackbarRequest,
} from "./useDocumentRuntime";
import { CopyBudget } from "./copyBudget";
import { DocumentErrorBoundary, DocumentErrorFallback } from "./DocumentErrorBoundary";
import {
  RenderFindings,
  actionFailureReport,
  tellHost,
  type DocumentErrorHandler,
  type DocumentErrorReport,
} from "./documentErrors";
import { Dialog, Snackbar } from "../components/primitives";
import { runDataSources, serializeResolvedQueries } from "../state/dataSources";
import { canSubscribe, openDataSourceSubscriptions } from "../state/dataSourceSubscriptions";

export interface UIDocumentRendererProps extends RenderOptions {
  document: UIDLDocument;
  /**
   * Told when the document fails while it renders: a widget that throws, a document whose
   * version this runtime cannot render, or one that renders more than `maxRenderedNodeCount` nodes. The fallback is on screen by then, and the report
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
  maxRenderedNodeCount,
  locale,
  messages,
  onError,
  findings,
}: UIDocumentRendererProps & { findings: RenderFindings }) {
  // A pass starts here. What it cannot render is noted from now on, and told after the commit.
  findings.begin(document.id, onError);
  // Every write to the store renders this component too, before the nodes that make instances again.
  const [budget] = useState(() => new CopyBudget());
  budget.begin();

  const store = useDocumentStateStore(document, stateStore);

  // Re-render when the document state store changes, so that the action context below holds
  // the data of now: the rows of a `$query` source are in the state. The nodes listen to the
  // store themselves, and a node renders again only when what it shows changes (ADR-0019).
  const storeState = useStoreState(store);

  // Drives "$query" dataSources (see state/dataSources.ts). A source is fetched again when its
  // *resolved* query changes, and only that source: an unrelated state write (opening a Dialog,
  // say), another source's filter, or a new `session` or `dataSources` object that holds the
  // same must not abort a request or fire it again. A new run of a source replaces the run of
  // that source that is still waiting (ADR-0018). A new adapter, a new store and a new
  // `dataRefreshToken` fetch every source again.
  const effectiveDataSources = dataSources ?? document.dataSources;
  const sourcesRef = useRef({ dataSources: effectiveDataSources, session });
  const fetchChangedRef = useRef<(() => void) | undefined>(undefined);
  const subscribeChangedRef = useRef<(() => void) | undefined>(undefined);

  // Declared before the effects below, so that they read the sources of this render on mount.
  useEffect(() => {
    sourcesRef.current = { dataSources: effectiveDataSources, session };
    fetchChangedRef.current?.();
    subscribeChangedRef.current?.();
  }, [effectiveDataSources, session]);

  useEffect(() => {
    if (!dataAdapter) return;

    // Cancels the runs of this effect when it is torn down: on unmount, and for another adapter,
    // store or refresh token, whose new runs then fetch every source again.
    const controller = new AbortController();
    // The resolved query of every source this effect has fetched. Kept by the effect, not across
    // effects: React StrictMode's mount, cleanup and mount again cancels the first fetch, and
    // the second mount must not take that query as fetched.
    let fetched: Record<string, string> = {};

    const fetchChanged = () => {
      const current = sourcesRef.current;
      const resolved = serializeResolvedQueries(current.dataSources, {
        state: store.getValue() as Record<string, unknown>,
        session: current.session,
      });
      const changed = Object.keys(resolved).filter((name) => fetched[name] !== resolved[name]);
      fetched = resolved;
      if (changed.length === 0) return;
      void runDataSources(
        current.dataSources,
        { adapter: dataAdapter, stateStore: store, session: current.session, signal: controller.signal },
        changed,
      );
    };

    fetchChangedRef.current = fetchChanged;
    fetchChanged();
    const unsubscribe = store.subscribe(fetchChanged);

    return () => {
      unsubscribe();
      controller.abort();
      if (fetchChangedRef.current === fetchChanged) fetchChangedRef.current = undefined;
    };
  }, [dataAdapter, store, dataRefreshToken]);

  // Drives the realtime feed of an adapter that has one (`DataAdapter.subscribe`). As with the
  // fetches, a source is subscribed to with its *resolved* query, and again when that changes.
  // A `dataRefreshToken` does not subscribe again: a feed delivers what changed on its own.
  useEffect(() => {
    if (!canSubscribe(dataAdapter)) return;

    const subscriptions = openDataSourceSubscriptions(dataAdapter, store);
    const subscribeChanged = () => subscriptions.update(sourcesRef.current.dataSources, sourcesRef.current.session);

    subscribeChangedRef.current = subscribeChanged;
    // Listens before it subscribes: an adapter may deliver at once, and a query may read that.
    const unsubscribe = store.subscribe(subscribeChanged);
    subscribeChanged();

    return () => {
      unsubscribe();
      subscriptions.close();
      if (subscribeChangedRef.current === subscribeChanged) subscribeChangedRef.current = undefined;
    };
  }, [dataAdapter, store]);

  // One `data` scope per state of the store, read by the action context and by every node.
  const dataOf = useMemo(() => dataScopeOf(effectiveDataSources), [effectiveDataSources]);
  const view = useMemo(
    () => resolveDocumentView(document, { theme, dataSources: effectiveDataSources }, storeState, dataOf),
    [document, theme, effectiveDataSources, storeState, dataOf],
  );

  // Before any node renders, and again when the rows of a repeated node may have changed. Those
  // of a parameter can come from the state.
  const rowsFromArguments = useMemo(() => repeatsOverParam(document.definitions), [document.definitions]);
  const countedState = rowsFromArguments ? view.stateSnapshot : undefined;
  const countedSession = rowsFromArguments ? session : undefined;
  useMemo(
    () =>
      assertRenderedNodeCount(
        document.root,
        { definitions: document.definitions, data: view.data, state: countedState, session: countedSession },
        maxRenderedNodeCount,
      ),
    [document.root, document.definitions, view.data, countedState, countedSession, maxRenderedNodeCount],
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

  // What every node reads besides the state. A new one renders every node again, so it is made
  // again only when one of these changes, each compared by identity: the host keeps them to keep
  // that cost. Another document `id` makes a new one too, so that what a node cannot render is
  // told for that document as well.
  const noteFailure = onError ? findings.note : undefined;
  const live = useMemo<LiveDocument>(
    () => ({
      documentId: document.id,
      store,
      subscribe: (listener) => store.subscribe(listener),
      dataOf,
      theme: view.theme,
      session,
      interpreter,
      registry,
      definitions: document.definitions,
      customComponents,
      noteFailure,
      flushFindings: findings.flush,
      budget,
    }),
    [
      document.id,
      store,
      dataOf,
      view.theme,
      session,
      interpreter,
      registry,
      document.definitions,
      customComponents,
      noteFailure,
      findings,
      budget,
    ],
  );
  // The theme's tokens as CSS variables under the style of the root's element, and `dark` for a dark theme.
  const rootTheming = useMemo(() => (view.theme ? rootThemingOf(view.theme) : undefined), [view.theme]);

  // After every commit, and not while the pass runs: the host may keep a report in its state.
  useEffect(() => {
    findings.tell(onError);
  });

  const layoutWrapped = withDocumentLayout(
    <DocumentTree live={live} root={document.root} rootTheming={rootTheming} />,
    document.layout,
  );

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
        tone={snackbar?.tone}
        onClose={() => setSnackbar(null)}
      />
    </>,
    { locale, messages },
  );
}
