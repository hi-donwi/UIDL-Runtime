import React, { createContext, memo, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import type { ComponentRegistry, Theme, UIDLNode } from "../types";
import type { ActionInterpreter } from "../actions/interpreter";
import type { DocumentStateStore } from "../state/createDocumentState";
import { ERROR_CODES } from "../errors/errors";
import { hasOwn } from "../utils/hasOwn";
import { normalizeNodeResponsive } from "../utils/responsive";
import type { DocumentErrorReport } from "./documentErrors";
import { instantiateComponent } from "./instantiateComponent";
import { withStyleUnder, type DataScopeOf } from "./renderDocument";
import {
  componentDefinition,
  leaveOut,
  planNode,
  renderView,
  repeatItemLocal,
  repeatItemNode,
  resolveEvents,
  viewOf,
  type NodePlan,
  type NodeView,
  type RenderScope,
  type ShownView,
} from "./RenderNode";

/**
 * What every node of a mounted document reads besides the state of its store. It stays the
 * same object for as long as the host passes the same values; a new one renders every node
 * again (ADR-0019).
 */
export interface LiveDocument {
  /**
   * The `id` of the document. No node reads it: another one makes another `LiveDocument`, so
   * that every node renders again and what one cannot render is told for that document too
   * (see `RenderFindings`).
   */
  documentId: string;
  store: DocumentStateStore;
  subscribe: (listener: () => void) => () => void;
  /** The `data` scope of a state of the store, the same object for the same state. */
  dataOf: DataScopeOf;
  theme: Theme | undefined;
  session: Record<string, unknown> | undefined;
  interpreter: ActionInterpreter;
  registry: ComponentRegistry | undefined;
  definitions: Record<string, UIDLNode> | undefined;
  customComponents: Record<string, React.ComponentType<Record<string, unknown>>> | undefined;
  /** Takes note of a node that cannot be rendered (see `RenderFindings.note`). */
  noteFailure: ((report: DocumentErrorReport) => void) | undefined;
  /** Tells the host what was noted, after a node commits (see `RenderFindings.flush`). */
  flushFindings: () => void;
}

const LiveDocumentContext = createContext<LiveDocument | null>(null);

function useLiveDocument(): LiveDocument {
  const live = useContext(LiveDocumentContext);
  if (live === null) throw new Error("[uidl-runtime] A document node renders inside DocumentTree only.");
  return live;
}

/**
 * The nodes of a mounted document, each a component of its own (ADR-0019). A node renders
 * again when what it shows changes, not whenever the state does. `rootStyle` goes under the
 * style of the root's element.
 */
export function DocumentTree({ live, root, rootStyle }: { live: LiveDocument; root: UIDLNode; rootStyle?: Record<string, unknown> }) {
  return (
    <LiveDocumentContext.Provider value={live}>
      {liveNode(root, undefined, undefined, rootStyle)}
    </LiveDocumentContext.Provider>
  );
}

interface NodeProps {
  node: UIDLNode;
  local: Record<string, unknown> | undefined;
  componentStack: string[] | undefined;
  /** Put under the style of the node's element: the theme's CSS variables, on the root. */
  outerStyle?: Record<string, unknown>;
}

function liveNode(
  node: UIDLNode,
  local: Record<string, unknown> | undefined,
  componentStack: string[] | undefined,
  outerStyle?: Record<string, unknown>,
): React.ReactNode {
  return node.componentId ? (
    <InstanceNode node={node} local={local} componentStack={componentStack} outerStyle={outerStyle} />
  ) : (
    <ElementNode node={node} local={local} componentStack={componentStack} outerStyle={outerStyle} />
  );
}

/** A node that names a component: renders the instance of its definition in its place. */
const InstanceNode = memo(function InstanceNode({ node, local, componentStack, outerStyle }: NodeProps) {
  const live = useLiveDocument();
  const expansion = useMemo(
    () => expansionOf(node, live.definitions, componentStack),
    [node, live.definitions, componentStack],
  );
  useEffect(() => live.flushFindings());

  if ("failure" in expansion) return leaveOut(node, live, expansion.failure.code, expansion.failure.message);
  return liveNode(expansion.instance, local, expansion.stack, outerStyle);
});

/**
 * What a node that names a component expands to: the instance of the definition, and the
 * component stack below it. Or why it cannot be expanded (see `componentDefinition`).
 */
function expansionOf(
  node: UIDLNode,
  definitions: Record<string, UIDLNode> | undefined,
  componentStack: string[] | undefined,
): { instance: UIDLNode; stack: string[] } | { failure: { code: string; message: string } } {
  const componentId = node.componentId ?? "";
  const found = componentDefinition(componentId, definitions, componentStack);
  if ("failure" in found) return found;
  return { instance: instantiateComponent(node, found.definition), stack: [...(componentStack ?? []), componentId] };
}

/** A node of the registry, or a custom node: its widget, and its children as nodes of their own. */
const ElementNode = memo(function ElementNode({ node, local, componentStack, outerStyle }: NodeProps) {
  const live = useLiveDocument();
  const normalized = useMemo(() => normalizeNodeResponsive(node), [node]);
  const scope = useMemo<RenderScope>(
    () => ({
      theme: live.theme,
      session: live.session,
      local,
      actionInterpreter: live.interpreter,
      registry: live.registry,
      definitions: live.definitions,
      customComponents: live.customComponents,
      componentStack,
      noteFailure: live.noteFailure,
    }),
    [live, local, componentStack],
  );
  const plan = useMemo(() => planNode(normalized, scope), [normalized, scope]);
  const view = useNodeView(live, normalized, plan, scope);
  const handlers = useMemo(
    () => resolveEvents(normalized.events ?? {}, live.interpreter, normalized.type),
    [normalized, live.interpreter],
  );
  useEffect(() => live.flushFindings());

  if (plan === undefined) {
    return leaveOut(node, live, ERROR_CODES.UNSUPPORTED_COMPONENT, `Unknown node type: ${node.type}`);
  }

  const element = renderView(normalized, plan, view, scope, handlers, {
    child: (child) => liveNode(child, local, componentStack),
    item: (item, index, itemName) => (
      <RepeatItem
        template={normalized}
        item={item}
        index={index}
        itemName={itemName}
        local={local}
        componentStack={componentStack}
      />
    ),
  });
  return outerStyle ? withStyleUnder(element, outerStyle) : element;
});

interface RepeatItemProps {
  template: UIDLNode;
  item: unknown;
  index: number;
  itemName: string;
  local: Record<string, unknown> | undefined;
  componentStack: string[] | undefined;
}

/** An item of a `repeat`: renders again when its item or its index changes, not when the list does. */
const RepeatItem = memo(function RepeatItem({ template, item, index, itemName, local, componentStack }: RepeatItemProps) {
  const node = useMemo(() => repeatItemNode(template, itemName, item, index), [template, itemName, item, index]);
  const itemLocal = useMemo(() => repeatItemLocal(local, itemName, item, index), [local, itemName, item, index]);
  return liveNode(node, itemLocal, componentStack);
});

const NO_VIEW: NodeView = { kind: "hidden" };

const listenToNothing = () => () => {};

/**
 * What `node` shows for the state of the store now. A node listens to the store only when what
 * it shows can change with the state; on every write it works its view out again and renders
 * again only when the view shows something else.
 */
function useNodeView(live: LiveDocument, node: UIDLNode, plan: NodePlan | undefined, scope: RenderScope): NodeView {
  const listens = plan !== undefined && readsScope(node, plan);
  const getView = useMemo(() => viewReader(live, node, plan, scope, listens), [live, node, plan, scope, listens]);
  return useSyncExternalStore(listens ? live.subscribe : listenToNothing, getView, getView);
}

/**
 * Reads the view of `node` for the state of the store now. It keeps the view it read last and
 * returns that same object for as long as the view shows the same, which is what
 * `useSyncExternalStore` compares. A node that does not listen is read once.
 */
function viewReader(
  live: LiveDocument,
  node: UIDLNode,
  plan: NodePlan | undefined,
  scope: RenderScope,
  listens: boolean,
): () => NodeView {
  let last: { state: Record<string, unknown>; view: NodeView } | undefined;
  return () => {
    const state = live.store.getValue() as Record<string, unknown>;
    if (last !== undefined && (last.state === state || !listens)) return last.view;
    const next = plan === undefined ? NO_VIEW : viewOf(node, plan, { ...scope, state, data: live.dataOf(state) });
    const view = last !== undefined && sameView(last.view, next) ? last.view : next;
    last = { state, view };
    return view;
  };
}

/**
 * Whether what `node` shows can change with the state, the session, the data or its item: a
 * binding or an expression in its props, a visibility condition, a data source by name, a
 * repeat over one, or a custom component, which receives the scopes whole.
 */
function readsScope(node: UIDLNode, plan: NodePlan): boolean {
  if (plan.kind === "custom" && plan.component !== undefined) return true;
  if (node.visibility?.condition) return true;
  if (plan.kind === "widget" && node.repeat !== undefined && !Array.isArray(node.repeat.dataSource)) return true;
  if (typeof plan.props.dataSource === "string") return true;
  return Object.values(plan.props).some(
    (value) => value !== null && typeof value === "object" && (hasOwn(value, "$bind") || hasOwn(value, "$expr")),
  );
}

/** Whether two views of a node show the same: the same values, each compared by identity. */
function sameView(a: NodeView, b: NodeView): boolean {
  switch (a.kind) {
    case "hidden":
      return b.kind === "hidden";
    case "repeat":
      return b.kind === "repeat" && a.items === b.items && a.itemName === b.itemName;
    case "shown":
      return b.kind === "shown" && sameValues(a.props, b.props) && sameScopes(a.scopes, b.scopes);
  }
}

function sameValues(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => hasOwn(b, key) && Object.is(a[key], b[key]));
}

function sameScopes(a: ShownView["scopes"], b: ShownView["scopes"]): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.state === b.state && a.session === b.session && a.data === b.data;
}
