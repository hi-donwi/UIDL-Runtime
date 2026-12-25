import React, { createContext, memo, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import type { ComponentRegistry, Theme, UIDLDefinition, UIDLNode } from "../types";
import type { ActionInterpreter } from "../actions/interpreter";
import type { DocumentStateStore } from "../state/createDocumentState";
import { ERROR_CODES } from "../errors/errors";
import { hasOwn } from "../utils/hasOwn";
import { normalizeNodeResponsive } from "../utils/responsive";
import { isResolvable, sameArguments, type Arguments } from "./componentParams";
import type { CopyBudget } from "./copyBudget";
import type { DocumentErrorReport } from "./documentErrors";
import { repeatItemLocal, repeatItemNode } from "./repeatItems";
import { withRootTheming, type DataScopeOf, type RootTheming } from "./renderDocument";
import {
  expandInstance,
  instanceArguments,
  leaveOut,
  placeBelow,
  planNode,
  readsRow,
  renderView,
  resolveEvents,
  viewOf,
  type DefinitionPlace,
  type InstanceExpansion,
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
  definitions: Record<string, UIDLDefinition> | undefined;
  customComponents: Record<string, React.ComponentType<Record<string, unknown>>> | undefined;
  /** Takes note of a node that cannot be rendered (see `RenderFindings.note`). */
  noteFailure: ((report: DocumentErrorReport) => void) | undefined;
  /** Tells the host what was noted, after a node commits (see `RenderFindings.flush`). */
  flushFindings: () => void;
  /** What the actions of this pass may still be copied to. The document begins it with each pass. */
  budget: CopyBudget;
}

const LiveDocumentContext = createContext<LiveDocument | null>(null);

function useLiveDocument(): LiveDocument {
  const live = useContext(LiveDocumentContext);
  if (live === null) throw new Error("[uidl-runtime] A document node renders inside DocumentTree only.");
  return live;
}

/**
 * The nodes of a mounted document, each a component of its own (ADR-0019). A node renders
 * again when what it shows changes, not whenever the state does. `rootTheming` goes on the
 * root's element.
 */
export function DocumentTree({ live, root, rootTheming }: { live: LiveDocument; root: UIDLNode; rootTheming?: RootTheming }) {
  return (
    <LiveDocumentContext.Provider value={live}>
      {liveNode(root, undefined, undefined, rootTheming)}
    </LiveDocumentContext.Provider>
  );
}

interface NodeProps {
  node: UIDLNode;
  local: Record<string, unknown> | undefined;
  place: DefinitionPlace | undefined;
  /** Put on the node's element, under its own style and classes: the theme's, on the root. */
  rootTheming?: RootTheming;
}

/** An instance that repeats and gives arguments: the node that names the component, and its place. */
interface RepeatedInstance {
  node: UIDLNode;
  place: DefinitionPlace | undefined;
}

function liveNode(
  node: UIDLNode,
  local: Record<string, unknown> | undefined,
  place: DefinitionPlace | undefined,
  rootTheming?: RootTheming,
): React.ReactNode {
  return node.componentId ? (
    <InstanceNode node={node} local={local} place={place} rootTheming={rootTheming} />
  ) : (
    <ElementNode node={node} local={local} place={place} rootTheming={rootTheming} />
  );
}

/** A node that names a component: renders the instance of its definition in its place. */
const InstanceNode = memo(function InstanceNode({ node, local, place, rootTheming }: NodeProps) {
  const live = useLiveDocument();
  const expansion = useExpansion(live, node, local, place);
  const repeated = useMemo(() => (readsRow(node, live.definitions) ? { node, place } : undefined), [node, live.definitions, place]);
  useEffect(() => live.flushFindings());

  if ("failure" in expansion) return leaveOut(node, live, expansion.failure.code, expansion.failure.message);
  return <ElementNode node={expansion.instance} local={local} place={expansion.place} rootTheming={rootTheming} repeated={repeated} />;
});

/**
 * The instance that `node` expands to for its arguments now. It is made again when one of them
 * changes, and then the nodes of the definition render again; what the instance was given does not.
 */
function useExpansion(
  live: LiveDocument,
  node: UIDLNode,
  local: Record<string, unknown> | undefined,
  place: DefinitionPlace | undefined,
): InstanceExpansion {
  const listens = Object.values(node.args ?? {}).some(isWorkedOut);
  const getArguments = useMemo(
    () =>
      storeReader<Arguments | undefined>(
        live,
        listens,
        (state) => instanceArguments(node, live.definitions, { local, state, session: live.session, data: live.dataOf(state) }),
        sameArguments,
      ),
    [live, node, local, listens],
  );
  const args = useSyncExternalStore(listens ? live.subscribe : listenToNothing, getArguments, getArguments);
  return useMemo(
    () => expandInstance(node, node.componentId ?? "", live.definitions, place, args, live.budget),
    [node, live.definitions, place, args, live.budget],
  );
}

/** A node of the registry, or a custom node: its widget, and its children as nodes of their own. */
const ElementNode = memo(function ElementNode({ node, local, place, rootTheming, repeated }: NodeProps & { repeated?: RepeatedInstance }) {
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
      place,
      noteFailure: live.noteFailure,
    }),
    [live, local, place],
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
    child: (child) => liveNode(child, local, placeBelow(child, place)),
    item: (item, index, itemName) =>
      repeated ? (
        <InstanceItem instance={repeated} item={item} index={index} itemName={itemName} local={local} />
      ) : (
        <RepeatItem template={normalized} item={item} index={index} itemName={itemName} local={local} place={place} />
      ),
  });
  return rootTheming ? withRootTheming(element, rootTheming) : element;
});

interface RowProps {
  item: unknown;
  index: number;
  itemName: string;
  local: Record<string, unknown> | undefined;
}

interface RepeatItemProps extends RowProps {
  template: UIDLNode;
  place: DefinitionPlace | undefined;
}

/** An item of a `repeat`: renders again when its item or its index changes, not when the list does. */
const RepeatItem = memo(function RepeatItem({ template, item, index, itemName, local, place }: RepeatItemProps) {
  const node = useMemo(() => repeatItemNode(template, itemName, item, index), [template, itemName, item, index]);
  const itemLocal = useMemo(() => repeatItemLocal(local, itemName, item, index), [local, itemName, item, index]);
  return liveNode(node, itemLocal, place);
});

/** An item of an instance that repeats and gives arguments: an instance of its own, which reads its row. */
const InstanceItem = memo(function InstanceItem({ instance, item, index, itemName, local }: RowProps & { instance: RepeatedInstance }) {
  const live = useLiveDocument();
  const itemLocal = useMemo(() => repeatItemLocal(local, itemName, item, index), [local, itemName, item, index]);
  const expansion = useExpansion(live, instance.node, itemLocal, instance.place);
  const node = useMemo(
    () => ("failure" in expansion ? undefined : repeatItemNode(expansion.instance, itemName, item, index)),
    [expansion, itemName, item, index],
  );
  if (node === undefined || "failure" in expansion) return null;
  return <ElementNode node={node} local={itemLocal} place={expansion.place} />;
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
  const getView = useMemo(
    () =>
      storeReader<NodeView>(
        live,
        listens,
        (state) => (plan === undefined ? NO_VIEW : viewOf(node, plan, { ...scope, state, data: live.dataOf(state) })),
        sameView,
      ),
    [live, node, plan, scope, listens],
  );
  return useSyncExternalStore(listens ? live.subscribe : listenToNothing, getView, getView);
}

/**
 * Reads something of a node for the state of the store now. It keeps what it read last and
 * returns that same object for as long as the next one is the same, which is what
 * `useSyncExternalStore` compares. A node that does not listen is read once.
 */
function storeReader<T>(
  live: LiveDocument,
  listens: boolean,
  read: (state: Record<string, unknown>) => T,
  isSame: (a: T, b: T) => boolean,
): () => T {
  let last: { state: Record<string, unknown>; value: T } | undefined;
  return () => {
    const state = live.store.getValue() as Record<string, unknown>;
    if (last !== undefined && (last.state === state || !listens)) return last.value;
    const next = read(state);
    const value = last !== undefined && isSame(last.value, next) ? last.value : next;
    last = { state, value };
    return value;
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
  return Object.values(plan.props).some(isWorkedOut);
}

/** Whether a prop or an argument gets its value from the scope. A value that was written in for a parameter is there already. */
function isWorkedOut(value: unknown): boolean {
  if (!isResolvable(value)) return false;
  const { $expr } = value;
  return hasOwn(value, "$bind") || typeof $expr !== "object" || $expr === null || !hasOwn($expr, "literal");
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
