import React from "react";
import type { ComponentRegistry, ComponentVariant, UIDLDefinition, UIDLNode, Theme } from "../types";
import { defaultRegistry } from "../registry/registry";
import { themeEngineOf, type ThemeEngine } from "../theme/engine";
import { normalizeNodeResponsive } from "../utils/responsive";
import { resolveVisibility as resolveBreakpointVisibility } from "../utils/tailwind";
import { resolveClassName, resolveThemelessInlineStyle } from "../theme/themeless";
import { cn } from "../utils/cn";
import { hasOwn } from "../utils/hasOwn";
import { evaluate, type RenderScope as ExprRenderScope } from "../expr/evaluate";
import { isBindPath, resolvePath } from "../state/bindings";
import type { ActionInterpreter } from "../actions/interpreter";
import type { Action } from "../types/actions";
import { ERROR_CODES } from "../errors/errors";
import { instantiateComponent } from "./instantiateComponent";
import { argumentsOf, withArguments, type Arguments, type ArgumentScope } from "./componentParams";
import { CopyBudget } from "./copyBudget";
import { repeatItemLocal, repeatItemNode } from "./repeatItems";
import { refusedPropReason, type PropOrigin } from "./documentProps";
import type { DocumentErrorReport } from "./documentErrors";
import { propReceiverOf } from "./propReceiver";

export interface RenderScope extends ExprRenderScope {
  theme?: Theme;
  local?: Record<string, unknown>;
  index?: number;
  actionInterpreter?: ActionInterpreter;
  registry?: ComponentRegistry;
  definitions?: Record<string, UIDLDefinition>;
  /** The definitions the node was written in. Unset for a node outside all of them. */
  place?: DefinitionPlace;
  /** Host-registered custom React components accessible via { type: "custom", props: { component: "Name" } } */
  customComponents?: Record<string, React.ComponentType<Record<string, unknown>>>;
  /**
   * Takes note of a node this pass cannot render, for the host's `onError`. It must not call
   * the host, because React is rendering. Unset, only a development build names the node.
   */
  noteFailure?: (report: DocumentErrorReport) => void;
  /** What the actions of this pass may still be copied to. `renderNode` starts one where there is none. */
  budget?: CopyBudget;
}

/** Where a node was written: inside the content of which definitions. */
export interface DefinitionPlace {
  /** The componentIds of those definitions, outermost first. One of them must not be expanded again. */
  stack: readonly string[];
  /**
   * What the instance of the innermost definition gave to it. These nodes were written where the
   * instance was, so an instance of the same definition among them is no circle.
   */
  given: { nodes: ReadonlySet<UIDLNode>; place: DefinitionPlace | undefined };
}

/** The place of `child`, a node below one that has `place`. */
export function placeBelow(child: UIDLNode, place: DefinitionPlace | undefined): DefinitionPlace | undefined {
  return place?.given.nodes.has(child) ? place.given.place : place;
}

type NodeComponent = React.ComponentType<Record<string, unknown>>;

/** Names a node this pass leaves out in the console of a development build, and notes it for the host. */
export function leaveOut(node: UIDLNode, scope: Pick<RenderScope, "noteFailure">, code: string, message: string): null {
  if (process.env.NODE_ENV !== "production") {
    console.warn(`[uidl-runtime] ${message}`);
  }
  scope.noteFailure?.({ code, message, source: "render", fatal: false, nodeId: node.id });
  return null;
}

const FORM_WIDGETS = new Set(["TextField", "Checkbox", "Switch", "Slider", "Select", "Textarea", "RadioGroup"]);

/**
 * Events whose handler is called with the value itself, not a DOM event. Named rather than
 * inferred from the widget so a document's `{ setState: { value: null } }` keeps one meaning:
 * "whatever this event carried".
 */
const VALUE_EVENTS = new Set(["onPageChange", "onPageSizeChange", "onFileSelect", "onFileAction", "onEventSelect"]);

/**
 * Renders a node and everything below it once, for the scope given. `renderUIDocument` renders
 * a document with it. `UIDocumentRenderer` renders each node as a component of its own instead
 * (`DocumentNode.tsx`); both go through `planNode`, `viewOf` and `renderView`.
 *
 * `instanceForRow` is set for an instance that repeats and gives arguments, which can read the
 * row: it makes the instance of each row.
 */
export function renderNode(
  node: UIDLNode,
  scope: RenderScope = {},
  instanceForRow?: (local: Record<string, unknown>) => UIDLNode,
): React.ReactNode {
  if (node.componentId) {
    const { componentId } = node;
    const budget = scope.budget ?? new CopyBudget();
    const expand = (local: Record<string, unknown> | undefined) =>
      expandInstance(node, componentId, scope.definitions, scope.place, instanceArguments(node, scope.definitions, { ...scope, local }), budget);
    const expansion = expand(scope.local);
    if ("failure" in expansion) return leaveOut(node, scope, expansion.failure.code, expansion.failure.message);

    const forRow = (local: Record<string, unknown>) => {
      const ofRow = expand(local);
      return "failure" in ofRow ? expansion.instance : ofRow.instance;
    };
    return renderNode(expansion.instance, { ...scope, budget, place: expansion.place }, readsRow(node, scope.definitions) ? forRow : undefined);
  }

  const plan = planNode(node, scope);
  if (plan === undefined) {
    return leaveOut(node, scope, ERROR_CODES.UNSUPPORTED_COMPONENT, `Unknown node type: ${node.type}`);
  }

  const normalized = normalizeNodeResponsive(node);
  const view = viewOf(normalized, plan, scope);
  return renderView(normalized, plan, view, scope, resolveEvents(normalized.events ?? {}, scope.actionInterpreter, normalized.type), {
    child: (child) => renderNode(child, { ...scope, place: placeBelow(child, scope.place) }),
    item: (item, index, itemName) => {
      const local = repeatItemLocal(scope.local, itemName, item, index);
      const template = instanceForRow ? instanceForRow(local) : normalized;
      return renderNode(repeatItemNode(template, itemName, item, index), { ...scope, local });
    },
  });
}

function definitionOf(componentId: string | undefined, definitions: Record<string, UIDLDefinition> | undefined): UIDLDefinition | undefined {
  return componentId !== undefined && definitions !== undefined && hasOwn(definitions, componentId) ? definitions[componentId] : undefined;
}

/** The arguments of an instance for `scope`, or `undefined` when its component takes none. */
export function instanceArguments(
  node: UIDLNode,
  definitions: Record<string, UIDLDefinition> | undefined,
  scope: ArgumentScope,
): Arguments | undefined {
  const definition = definitionOf(node.componentId, definitions);
  return definition && argumentsOf(definition, node, scope);
}

/** Whether each row of an instance is an instance of its own: it repeats, and its component takes arguments. */
export function readsRow(node: UIDLNode, definitions: Record<string, UIDLDefinition> | undefined): boolean {
  return node.repeat !== undefined && definitionOf(node.componentId, definitions)?.params !== undefined;
}

/**
 * What a node that names `componentId` expands to: the instance of the definition for these
 * arguments, and the place of the nodes below it. Or why it cannot be expanded where it is: it
 * was written in the content of that same definition, or the document has no such definition.
 * Throws a `CopiedActionsLimitError` when the actions it is given are more than `budget` has left.
 */
export function expandInstance(
  node: UIDLNode,
  componentId: string,
  definitions: Record<string, UIDLDefinition> | undefined,
  place: DefinitionPlace | undefined,
  args: Arguments | undefined,
  budget: CopyBudget,
): InstanceExpansion {
  const stack = [...(place?.stack ?? []), componentId];
  if (place?.stack.includes(componentId)) {
    const message = `Circular componentId reference detected: ${stack.join(" -> ")}`;
    return { failure: { code: ERROR_CODES.DOCUMENT_VALIDATION, message } };
  }
  const definition = definitionOf(componentId, definitions);
  if (!definition) {
    return { failure: { code: ERROR_CODES.UNSUPPORTED_COMPONENT, message: `Unknown componentId: ${componentId}` } };
  }

  const nodes = new Set([...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()]);
  const content = args ? withArguments(definition, args, definitions, budget) : definition;
  return { instance: instantiateComponent(node, content), place: { stack, given: { nodes, place } } };
}

export type InstanceExpansion =
  | { instance: UIDLNode; place: DefinitionPlace }
  | { failure: { code: string; message: string } };

/**
 * What a node is, whatever the state of its document: decided by the node, the theme, the
 * registry and the host's components alone.
 */
export interface NodePlan {
  /** A widget of the registry, or a `custom` or `slot` node that asks the host for a component. */
  kind: "widget" | "custom";
  /** The component that receives the props. A custom node without one shows a placeholder. */
  component: NodeComponent | undefined;
  /** The component a custom node asks for, `""` when it names none. */
  customName: string;
  /** The props before bindings and expressions are resolved, a widget's theme variant under them. */
  props: Record<string, unknown>;
  variant?: ComponentVariant;
  themeEngine?: ThemeEngine;
}

/** The plan of a node that does not name a component, or `undefined` for a type the registry does not hold. */
export function planNode(node: UIDLNode, scope: RenderScope): NodePlan | undefined {
  // First-class custom component slot / extension escape-hatch
  if (node.type === "custom" || node.type === "slot") {
    const customName =
      (node.props?.component as string | undefined) ||
      (node.props?.name as string | undefined) ||
      node.name ||
      node.componentId ||
      node.ref ||
      "";
    return { kind: "custom", component: scope.customComponents?.[customName], customName, props: node.props ?? {} };
  }

  const entry = (scope.registry ?? defaultRegistry).get(node.type);
  if (!entry) return undefined;

  const themeEngine = scope.theme ? themeEngineOf(scope.theme) : undefined;
  const variant = node.themeRef && themeEngine ? themeEngine.resolveComponentVariant(node.type, node.themeRef) : undefined;
  return {
    kind: "widget",
    component: entry.component as NodeComponent,
    customName: "",
    props: { ...variant?.props, ...(node.props ?? {}) },
    variant,
    themeEngine,
  };
}

/**
 * What a node shows for one state of its document: every part of it that a binding or an
 * expression decides. `UIDocumentRenderer` renders a node again only when this changes.
 */
export type NodeView = HiddenView | RepeatView | ShownView;

export interface HiddenView {
  kind: "hidden";
}

export interface RepeatView {
  kind: "repeat";
  items: unknown[];
  itemName: string;
}

export interface ShownView {
  kind: "shown";
  /** The props after bindings and expressions, without the props the widget must not receive. */
  props: Record<string, unknown>;
  /** What a development build says when the node renders: bindings it cannot read, props it leaves out. */
  notes: string[];
  /** The scopes a custom component receives whole. */
  scopes?: Pick<RenderScope, "state" | "session" | "data">;
}

const HIDDEN: HiddenView = { kind: "hidden" };

/** What `node`, planned as `plan`, shows for `scope`. It calls nothing and changes nothing. */
export function viewOf(node: UIDLNode, plan: NodePlan, scope: RenderScope): NodeView {
  if (!resolveVisibility(node, scope)) return HIDDEN;

  if (plan.kind === "widget" && node.repeat) {
    const items = repeatItemsOf(node.repeat, scope);
    if (items) return { kind: "repeat", items, itemName: (node.repeat.itemName as string) ?? "item" };
  }

  const notes: string[] = [];
  const props = resolveProps(plan.props, scope, { nodeId: node.id, nodeType: node.type, component: plan.component }, notes);
  if (plan.kind === "custom") {
    const scopes = plan.component ? { state: scope.state, session: scope.session, data: scope.data } : undefined;
    return { kind: "shown", props, notes, scopes };
  }
  return { kind: "shown", props: resolveDataSourceProps(props, scope), notes };
}

function repeatItemsOf(repeat: Record<string, unknown>, scope: RenderScope): unknown[] | undefined {
  if (Array.isArray(repeat.dataSource)) return repeat.dataSource;
  if (typeof repeat.dataSource === "string" && scope.data) {
    const resolved = scope.data[repeat.dataSource];
    if (Array.isArray(resolved)) return resolved;
  }
  return undefined;
}

/** How `renderView` renders what is below a node: a child, and an item of its repeat. */
export interface ViewRenderers {
  child: (child: UIDLNode) => React.ReactNode;
  item: (item: unknown, index: number, itemName: string) => React.ReactNode;
}

/** The element of a node that shows `view`. A custom node the host has no component for is noted here. */
export function renderView(
  node: UIDLNode,
  plan: NodePlan,
  view: NodeView,
  scope: RenderScope,
  handlers: Record<string, unknown>,
  render: ViewRenderers,
): React.ReactNode {
  if (view.kind === "hidden") return null;

  if (view.kind === "repeat") {
    return view.items.map((item, index) => (
      <React.Fragment key={`${node.id}-repeat-${index}`}>
        {render.item(item, index, view.itemName)}
      </React.Fragment>
    ));
  }

  if (process.env.NODE_ENV !== "production") {
    for (const note of view.notes) console.warn(note);
  }

  if (plan.kind === "custom") return renderCustom(node, plan, view, scope, handlers, render);

  const { variant, themeEngine } = plan;
  const Component = plan.component as NodeComponent;
  const mergedStyle = { ...variant?.style, ...(node.style ?? {}) };
  const props = view.props;
  const styleClassName = themeEngine
    ? themeEngine.resolveStyleIntent(mergedStyle as never)
    : resolveClassName(mergedStyle);
  const inlineStyle = themeEngine
    ? themeEngine.resolveInlineStyle(mergedStyle as never)
    : resolveThemelessInlineStyle(mergedStyle);

  const breakpointVisibilityClassName = resolveBreakpointVisibility(node.visibility);

  const className = cn(
    variant?.className,
    styleClassName,
    breakpointVisibilityClassName,
    props.className as string | undefined,
  );

  const propsStyle = typeof props.style === "object" && props.style !== null ? props.style : undefined;
  const finalStyle = { ...inlineStyle, ...propsStyle };

  return (
    <Component
      {...props}
      data-node-id={node.id}
      data-testid={node.testId}
      className={className || undefined}
      style={Object.keys(finalStyle).length > 0 ? finalStyle : undefined}
      {...handlers}
    >
      {node.children?.map((child) => (
        <React.Fragment key={child.id}>
          {render.child(child)}
        </React.Fragment>
      ))}
      {node.slots &&
        Object.entries(node.slots).map(([slotName, slotNodes]) => (
          <React.Fragment key={slotName}>
            {slotNodes.map((slotNode) => (
              <React.Fragment key={slotNode.id}>
                {render.child(slotNode)}
              </React.Fragment>
            ))}
          </React.Fragment>
        ))}
    </Component>
  );
}

function renderCustom(
  node: UIDLNode,
  plan: NodePlan,
  view: ShownView,
  scope: RenderScope,
  handlers: Record<string, unknown>,
  render: ViewRenderers,
): React.ReactNode {
  const mergedProps = view.props;
  const CustomComponent = plan.component;
  if (CustomComponent) {
    return (
      <CustomComponent
        {...mergedProps}
        id={node.id}
        data-node-id={node.id}
        data-testid={node.testId}
        state={view.scopes?.state}
        session={view.scopes?.session}
        data={view.scopes?.data}
        onAction={actionRunnerOf(scope.actionInterpreter)}
        {...handlers}
      >
        {node.children?.map((child) => (
          <React.Fragment key={child.id}>
            {render.child(child)}
          </React.Fragment>
        ))}
      </CustomComponent>
    );
  }

  // Graceful fallback slot placeholder when component is not in registry. A slot without a
  // name asks for no component, so there is nothing to tell the host about it.
  if (plan.customName) {
    scope.noteFailure?.({
      code: ERROR_CODES.UNSUPPORTED_COMPONENT,
      message: `No custom component "${plan.customName}" is registered`,
      source: "render",
      fatal: false,
      nodeId: node.id,
    });
  }
  return (
    <div
      data-node-id={node.id}
      data-testid={node.testId}
      data-custom-slot={plan.customName || node.id}
      className={cn(
        "rounded border border-dashed border-gray-300 p-4 text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400",
        mergedProps.className as string | undefined,
      )}
    >
      {plan.customName ? `Custom Slot: ${plan.customName}` : `Slot: ${node.id}`}
      {node.children?.map((child) => (
        <React.Fragment key={child.id}>
          {render.child(child)}
        </React.Fragment>
      ))}
    </div>
  );
}

type ActionRunner = (action: Action | Action[], payload?: unknown) => void;

const runners = new WeakMap<ActionInterpreter, ActionRunner>();
const runNothing: ActionRunner = () => {};

/** The `onAction` a custom component receives: runs what it is given on the document's interpreter. */
function actionRunnerOf(interpreter: ActionInterpreter | undefined): ActionRunner {
  if (!interpreter) return runNothing;
  let runner = runners.get(interpreter);
  if (runner === undefined) {
    runner = (action, payload) => {
      const sequence = Array.isArray(action) ? action : [action];
      interpreter.execute({ sequence }, payload);
    };
    runners.set(interpreter, runner);
  }
  return runner;
}

/** The node a set of props belongs to, and the component that will receive them. */
interface PropTarget {
  nodeId: string;
  nodeType: string;
  component: unknown;
}

/**
 * Resolves the bindings and expressions in `props` and leaves out what must not reach the
 * widget. What a development build should say about them is added to `notes`.
 */
function resolveProps(
  props: Record<string, unknown>,
  scope: RenderScope,
  target: PropTarget,
  notes: string[],
): Record<string, unknown> {
  const resolved: Record<string, unknown> = {};
  const receiver = propReceiverOf(target.component);

  for (const [key, value] of Object.entries(props)) {
    let resolvedValue = value;
    let origin: PropOrigin = "literal";
    if (isRepeatedItem(key, value, scope)) {
      origin = "resolved";
    } else if (value && typeof value === "object" && hasOwn(value, "$bind")) {
      resolvedValue = resolveBinding((value as { $bind: string }).$bind, scope, notes);
      origin = "resolved";
    } else if (value && typeof value === "object" && hasOwn(value, "$expr")) {
      resolvedValue = evaluate((value as { $expr: unknown }).$expr, scope);
      origin = "resolved";
    }

    const reason = refusedPropReason(key, resolvedValue, origin, receiver);
    if (reason !== undefined) {
      if (process.env.NODE_ENV !== "production") {
        notes.push(
          `[uidl-runtime] Node "${target.nodeId}" (${target.nodeType}): prop "${key}" is not passed on, because ${reason}.`,
        );
      }
      continue;
    }
    resolved[key] = resolvedValue;
  }

  return resolved;
}

/** Whether a prop is the item that a `repeat` gave the node: a row of data, which is passed on as it is. */
function isRepeatedItem(key: string, value: unknown, scope: RenderScope): boolean {
  return typeof value === "object" && scope.local !== undefined && hasOwn(scope.local, key) && scope.local[key] === value;
}

function resolveDataSourceProps(
  props: Record<string, unknown>,
  scope: RenderScope,
): Record<string, unknown> {
  if (typeof props.dataSource !== "string" || props.rows !== undefined) {
    return props;
  }

  const rows = scope.data?.[props.dataSource];
  if (!Array.isArray(rows)) {
    return props;
  }

  return { ...props, rows };
}

function resolveBinding(path: string, scope: RenderScope, notes: string[]): unknown {
  const resolved = resolvePath(path, scope);
  if (process.env.NODE_ENV !== "production" && !isBindPath(path)) {
    notes.push(`[uidl-runtime] Unrecognized binding prefix in path: ${path}`);
  }
  return resolved;
}

function resolveVisibility(node: UIDLNode, scope: RenderScope): boolean {
  const condition = node.visibility?.condition;
  if (!condition) return true;
  return Boolean(evaluate(condition, scope));
}

export function resolveEvents(
  events: Record<string, unknown>,
  interpreter?: ActionInterpreter,
  nodeType?: string,
): Record<string, unknown> {
  const handlers: Record<string, unknown> = {};

  // DataTable row actions are matched by name (DataTableAction.event) against this same `events`
  // map, not by native DOM event name — the generic loop below only understands onClick/onChange/
  // etc. shaped handlers, so DataTable is handled separately and returns early: running the
  // generic loop too would also attach e.g. `handlers.onOpen` as a literal prop, which React
  // warns about as an unrecognized DOM event handler on the underlying <section>.
  if (nodeType === "DataTable") {
    if (interpreter) {
      handlers.onRowAction = (row: Record<string, unknown>, action: { label: string; event?: string }) => {
        const eventKey = action.event ?? (events["onRowAction"] ? "onRowAction" : action.label);
        const actionPayload = events[eventKey] ?? events["onRowAction"] ?? events[action.label];
        if (!actionPayload) return;
        const sequence = Array.isArray(actionPayload) ? (actionPayload as Action[]) : [actionPayload as Action];
        interpreter.execute({ sequence }, row);
      };
      // Meridian opens a document by clicking its row, not a per-row button, so `onOpen` has to
      // reach the widget as a row handler too — the same event key either affordance fires.
      if (Array.isArray(events["onOpen"])) {
        handlers.onRowOpen = (row: Record<string, unknown>) => {
          interpreter.execute({ sequence: events["onOpen"] as Action[] }, row);
        };
      }
      // A column header sorts only when the document says what sorting does.
      if (Array.isArray(events["onSortChange"])) {
        handlers.onSortChange = (sort: { field: string; dir: string }) => {
          interpreter.execute({ sequence: events["onSortChange"] as Action[] }, sort);
        };
      }
    }
    return handlers;
  }

  for (const [event, action] of Object.entries(events)) {
    if (!interpreter || !Array.isArray(action)) {
      continue;
    }

    const createHandler = (actionPayload: Action[], extractValue?: (e: React.ChangeEvent) => unknown) => {
      return (e: React.ChangeEvent) => {
        const value = extractValue?.(e);
        interpreter.execute({ sequence: actionPayload }, value);
      };
    };

    if (event === "onChange" && nodeType && FORM_WIDGETS.has(nodeType)) {
      const extractValue = getValueExtractor(nodeType);
      handlers[event] = createHandler(action, extractValue);
    } else if (VALUE_EVENTS.has(event)) {
      // Widgets that hand their handler a plain value rather than a DOM event — PageBar's
      // page number, for instance. Without this the value never reaches `setState`'s
      // `value: null` ("use what the event carried") and the action wrote undefined.
      handlers[event] = createHandler(action, (value) => value as unknown);
    } else {
      handlers[event] = createHandler(action);
    }
  }

  return handlers;
}

function getValueExtractor(nodeType: string): ((e: React.ChangeEvent) => unknown) | undefined {
  switch (nodeType) {
    case "TextField":
      return (e) => (e.target as HTMLInputElement).value;
    case "Checkbox":
      return (e) => (e.target as HTMLInputElement).checked;
    case "Switch":
      // The switch is a button, so the click carries the state it had; the new one is its opposite.
      return (e) => (e.currentTarget as Element).getAttribute("aria-checked") !== "true";
    case "Slider":
      return (e) => Number((e.target as HTMLInputElement).value);
    case "Select":
      return (e) => (e.target as HTMLSelectElement).value;
    case "Textarea":
      return (e) => (e.target as HTMLTextAreaElement).value;
    case "RadioGroup":
      return (e) => (e.target as HTMLInputElement).value;
    default:
      return undefined;
  }
}
