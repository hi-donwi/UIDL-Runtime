import React from "react";
import type { ComponentRegistry, UIDLDocument, Theme, LayoutConfig } from "../types";
import { renderNode } from "./RenderNode";
import { getTheme } from "../theme/registry";
import { themeToCssVariablesMap } from "../theme/tailwind";
import { getByPath, type DocumentStateStore } from "../state/createDocumentState";
import { isAddressableDataSourceName, isQueryDataSource } from "../state/dataSources";
import { createEventBus, type EventBus } from "../actions/eventBus";
import { ActionInterpreter, type ActionHostContext, type ApiAllowlist } from "../actions/interpreter";
import { assertSupportedDocumentVersion } from "../version";
import type { DataAdapter } from "../data/types";
import type { CommandHandler, DownloadHandler, MutationHandler } from "../types/actions";
import { resolveContainerStyles } from "../components/primitives";
import { RuntimeMessagesProvider } from "../i18n/RuntimeMessagesProvider";
import type { RuntimeMessages } from "../i18n/runtimeMessages";

export interface RenderOptions {
  theme?: Theme;
  stateStore?: DocumentStateStore;
  session?: Record<string, unknown>;
  dataSources?: Record<string, unknown>;
  /**
   * A `DataAdapter` to resolve `{"$query": {...}}` entries in `dataSources` against. Only
   * `<UIDocumentRenderer />` actually issues the fetches (it owns the effect loop that reruns a
   * query when its `$bind`-resolved params change); passing this to `renderUIDocument` still
   * lets its single pass render the `state.$data.<name>.status === "loading"` placeholder
   * correctly, but nothing will ever resolve it — see the `$query`-without-Renderer warning
   * below.
   */
  dataAdapter?: DataAdapter;
  /**
   * Host-controlled invalidation token for live data feeds. When this value changes,
   * `UIDocumentRenderer` re-runs unchanged `$query` data sources once. A host can increment it
   * from an SSE/WebSocket change notification without mutating document state or query params.
   */
  dataRefreshToken?: unknown;
  /**
   * Host-owned handler for UIDL `mutate` actions. Wire this to an adapter-backed domain service
   * in demos, and later to the same HTTP contract, so business writes stay outside components.
   */
  mutationHandler?: MutationHandler;
  /** Host-owned handler for UIDL `command` actions. Unset means commands are disabled. */
  commandHandler?: CommandHandler;
  /** Host-owned handler for UIDL `download` actions. Unset means downloads are disabled. */
  downloadHandler?: DownloadHandler;
  onRouteChange?: (route: string | Record<string, unknown>) => void;
  registry?: ComponentRegistry;
  /**
   * Optional custom React components accessible inside UIDL documents via
   * `{ "type": "custom", "props": { "component": "MyCustomComponent" } }` or `{ "type": "slot" }`.
   */
  customComponents?: Record<string, React.ComponentType<Record<string, unknown>>>;
  /**
   * Hosts a document's `api` actions are allowed to call. `api` actions refuse to run unless
   * this is set — see `ActionInterpreter`'s constructor for why the default is fail-closed.
   */
  apiAllowlist?: ApiAllowlist;
  /** Max `api` response body size in bytes before the request is aborted. Default 5MB. */
  apiMaxResponseBytes?: number;
  /** Max number of `api` actions to run concurrently; further calls fail fast. Default 6. */
  apiMaxConcurrentCalls?: number;
  /**
   * BCP 47 tag for the runtime's own text (close buttons, pagination, empty states, accessible
   * names) and the default number/date formatting locale of components that format values.
   * A tag without a built-in catalog keeps English text. Unset means English and `en-US`.
   */
  locale?: string;
  /**
   * Overrides for individual runtime messages, applied over the `locale` catalog. A host with
   * a language that has no built-in catalog passes a complete catalog here.
   */
  messages?: Partial<RuntimeMessages>;
}

export interface RenderContext {
  theme: Theme | undefined;
  data: Record<string, unknown>;
  stateSnapshot: Record<string, unknown> | undefined;
  session: Record<string, unknown> | undefined;
  customComponents?: Record<string, React.ComponentType<Record<string, unknown>>>;
  eventBus: EventBus;
  interpreter: ActionInterpreter;
}

/** What one render pass reads: the theme, the `data` scope and the state as it is now. */
export interface DocumentView {
  theme: Theme | undefined;
  data: Record<string, unknown>;
  stateSnapshot: Record<string, unknown> | undefined;
  /** The data sources in effect: the host's, or else the document's. */
  dataSources: Record<string, unknown> | undefined;
}

/**
 * Resolves what a render pass reads. `storeState` is the whole state of the state store when
 * there is one; without a store the document's own initial `state` is shown.
 */
export function resolveDocumentView(
  document: UIDLDocument,
  options: Pick<RenderOptions, "theme" | "dataSources">,
  storeState: Record<string, unknown> | undefined,
): DocumentView {
  assertSupportedDocumentVersion(document.version);
  const theme = options.theme ?? getTheme(document.theme ?? "");
  const dataSources = options.dataSources ?? document.dataSources;

  const data: Record<string, unknown> = {};

  if (dataSources) {
    for (const [name, config] of Object.entries(dataSources)) {
      if (!isAddressableDataSourceName(name)) continue;
      if (Array.isArray(config)) {
        data[name] = config;
      } else if (isQueryDataSource(config)) {
        // The actual fetch is driven by <UIDocumentRenderer />'s effect loop (see
        // runDataSources/serializeResolvedQueries in state/dataSources.ts) — this only surfaces
        // whatever has already landed in state.$data.<name>.rows, or [] before the first
        // resolution, so widgets bound via props.dataSource never see `undefined`.
        const resolvedRows = storeState ? getByPath(storeState, `$data.${name}.rows`) : undefined;
        data[name] = Array.isArray(resolvedRows) ? resolvedRows : [];
      }
    }
  }

  return { theme, data, stateSnapshot: storeState ?? document.state, dataSources };
}

/** The host's side of an action context, as the render options and the view give it now. */
export function hostActionContext(options: RenderOptions, view: DocumentView): ActionHostContext {
  return {
    session: options.session,
    data: view.data,
    mutationHandler: options.mutationHandler,
    commandHandler: options.commandHandler,
    downloadHandler: options.downloadHandler,
    dataSources: view.dataSources,
    dataAdapter: options.dataAdapter,
    apiAllowlist: options.apiAllowlist,
    apiMaxResponseBytes: options.apiMaxResponseBytes,
    apiMaxConcurrentCalls: options.apiMaxConcurrentCalls,
  };
}

/**
 * Builds everything renderNode needs (theme, resolved data sources, an ActionInterpreter wired
 * to a fresh EventBus) without rendering anything. This is the context of one pass: every call
 * makes a new event bus and a new interpreter, which is what `renderUIDocument` needs.
 * `UIDocumentRenderer` keeps one of each for as long as it is mounted instead (see
 * `useDocumentRuntime`), so that an action still running after a re-render reports to the
 * listeners the document has then.
 */
export function createRenderContext(document: UIDLDocument, options: RenderOptions = {}): RenderContext {
  const stateStore = options.stateStore;
  const view = resolveDocumentView(document, options, stateStore?.getValue() as Record<string, unknown> | undefined);

  const eventBus = createEventBus();
  if (options.onRouteChange) {
    eventBus.on("route-change", (route) => {
      options.onRouteChange!(route as string | Record<string, unknown>);
    });
  }

  const interpreter = new ActionInterpreter({ ...hostActionContext(options, view), stateStore, eventBus });

  return {
    theme: view.theme,
    data: view.data,
    stateSnapshot: view.stateSnapshot,
    session: options.session,
    customComponents: options.customComponents,
    eventBus,
    interpreter,
  };
}

/**
 * Renders a document to React elements once. Does not render anything for `showDialog`/
 * `showSnackbar` actions — those still fire their events on an internal event bus (so
 * `setState`/`navigate`/etc keep working), but nothing is listening to actually show a dialog
 * or snackbar, since this function returns a static tree with no ongoing subscription. Use
 * `UIDocumentRenderer` instead when a document's dialog/snackbar actions need to visibly do
 * something.
 *
 * What the pass throws is thrown to the caller, and nothing is put around the returned tree
 * to catch what a widget throws later. `UIDocumentRenderer` keeps a failing document from
 * the page around it.
 */
let warnedAboutUnresolvedQuery = false;

/**
 * `renderUIDocument` is a single pass with no way to react to a promise settling later, so a
 * `$query` data source it encounters will render its `loading` placeholder and then simply never
 * resolve. Warn once (not per document) so this doesn't drown out other console output the same
 * way the existing showDialog/showSnackbar warning does in README.
 */
function warnIfUnresolvedQuery(document: UIDLDocument): void {
  if (warnedAboutUnresolvedQuery || !document.dataSources) return;
  const hasQuery = Object.values(document.dataSources).some(isQueryDataSource);
  if (!hasQuery) return;
  warnedAboutUnresolvedQuery = true;
  console.warn(
    '[uidl-runtime] renderUIDocument() found a "$query" dataSource but has no way to resolve it — ' +
      "it renders a single, static pass and never re-renders when a promise settles. Use " +
      "<UIDocumentRenderer document={...} dataAdapter={...} /> instead for any document with a " +
      '"$query" dataSource, the same way it\'s already required for showDialog/showSnackbar actions.',
  );
}

export function renderUIDocument(
  document: UIDLDocument,
  options: RenderOptions = {},
): React.ReactNode {
  warnIfUnresolvedQuery(document);
  const { theme, data, stateSnapshot, session, customComponents, interpreter } = createRenderContext(document, options);

  const rendered = renderNode(document.root, {
    theme,
    state: stateSnapshot,
    session,
    data,
    actionInterpreter: interpreter,
    registry: options.registry,
    definitions: document.definitions,
    customComponents,
  });

  const themed = withThemeCssVariables(rendered, theme);
  return withRuntimeMessages(withDocumentLayout(themed, document.layout), options);
}

/**
 * Wraps rendered content in a `RuntimeMessagesProvider` when the host set `locale` or
 * `messages`; otherwise returns it unchanged so the default tree has no extra element.
 */
export function withRuntimeMessages(
  rendered: React.ReactNode,
  options: Pick<RenderOptions, "locale" | "messages">,
): React.ReactNode {
  if (options.locale === undefined && options.messages === undefined) return rendered;
  return React.createElement(
    RuntimeMessagesProvider,
    { locale: options.locale, messages: options.messages },
    rendered,
  );
}

/**
 * Wraps rendered document content in a container shell conforming to document.layout constraints.
 * Provides consistent maximum widths ("constrained" -> 80rem, "narrow" -> 48rem), responsive padding,
 * and centering out of the box without requiring manual consumer CSS patches.
 */
export function withDocumentLayout(rendered: React.ReactNode, layout?: LayoutConfig): React.ReactNode {
  if (!layout) return rendered;
  const { className, style } = resolveContainerStyles(layout);
  if (!className && !style) return rendered;

  return React.createElement(
    "div",
    {
      "data-uidl-layout-shell": "true",
      className,
      style,
    },
    rendered,
  );
}

/**
 * CSS custom properties for the theme's tokens are set once on the root element so
 * `var(--color-primary)`-style references (from ThemeEngine.resolveInlineStyle) resolve for
 * every descendant, without needing a global stylesheet or build-time Tailwind support.
 */
export function withThemeCssVariables(rendered: React.ReactNode, theme: Theme | undefined): React.ReactNode {
  if (theme && React.isValidElement(rendered)) {
    const cssVariables = themeToCssVariablesMap(theme);
    const existingStyle = (rendered.props as { style?: Record<string, unknown> }).style;
    return React.cloneElement(rendered as React.ReactElement<{ style?: Record<string, unknown> }>, {
      style: { ...cssVariables, ...existingStyle },
    });
  }

  return rendered;
}
