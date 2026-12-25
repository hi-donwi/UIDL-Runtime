import type { ComponentPatch, UIDLDefinition, UIDLNode } from "../types";
import { evaluate, type AggExpr, type RenderScope } from "../expr/evaluate";
import { isParamPath, resolvePath } from "../state/bindings";
import { hasOwn } from "../utils/hasOwn";
import { CopyBudget } from "./copyBudget";

/**
 * The parameters of a component (ADR-0029). A definition declares them, an instance gives their
 * arguments, and the content of the definition reads them as `param.<name>`.
 *
 * An instance gets a copy of the definition in which every parameter is replaced by its argument,
 * so the rest of the renderer knows nothing of parameters, and a node that was given to another
 * instance keeps the arguments of the place where it was written.
 */

/**
 * What an instance gave for a parameter. What the document wrote stands where the parameter is
 * read, as if it had been written there. What was computed is data, and is never read as a
 * binding, an expression or an action.
 */
export type Argument =
  | { kind: "written"; value: unknown }
  | { kind: "computed"; value: unknown }
  | { kind: "actions"; actions: readonly unknown[] };

/** The argument of every parameter that has one. A parameter without one reads as nothing. */
export type Arguments = ReadonlyMap<string, Argument>;

/** What `argumentsOf` reads to work out an argument that is a binding or an expression. */
export type ArgumentScope = Pick<RenderScope, "local" | "state" | "session" | "route" | "data">;

/** An expression that gives nothing. */
const NOTHING = { $expr: { literal: null } } as const;

/** The keys under which an action holds one action that follows it. */
const FOLLOW_UP_KEYS = new Set(["then", "else", "onSuccess", "onError"]);

/** The actions that work out a `$bind` or an `$expr` however deep it is in one of their fields. */
const DEEP_ACTION_KINDS = new Set(["mutate", "command", "download"]);

/** The fields that an action hands on as they are, where data can do no more than be sent or shown. */
const PLAIN_ACTION_FIELDS = new Map<string, readonly string[]>([
  ["api", ["body"]],
  ["showSnackbar", ["message", "duration"]],
  ["showDialog", ["title", "content"]],
]);

/** Whether an instance replaces a parameter in this field of an action, or somewhere inside it. */
export function readsParamsInField(kind: string, value: unknown): boolean {
  return DEEP_ACTION_KINDS.has(kind) || isResolvable(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether a value is worked out when it is read, as a prop is: a `$bind` or an `$expr`. */
export function isResolvable(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && (hasOwn(value, "$bind") || hasOwn(value, "$expr"));
}

/** The path of a value that is a reference to a parameter, such as `param.title`. */
export function paramPathOf(value: unknown): string | undefined {
  return isRecord(value) && typeof value.$bind === "string" && isParamPath(value.$bind) ? value.$bind : undefined;
}

/** A single action or a list of them, as a list. */
export function actionList(actions: unknown): readonly unknown[] {
  return Array.isArray(actions) ? actions : [actions];
}

function isNothing(value: unknown): value is null | undefined {
  return value === undefined || value === null;
}

/**
 * The arguments `instance` gives to `definition`, or `undefined` when the definition declares no
 * parameter. An argument is read as a prop is: a `$bind` or an `$expr` gets its value where the
 * instance stands, and anything else is as it was written.
 */
export function argumentsOf(definition: UIDLDefinition, instance: UIDLNode, scope: ArgumentScope): Arguments | undefined {
  if (!isRecord(definition.params)) return undefined;

  const given: Record<string, unknown> = isRecord(instance.args) ? instance.args : {};
  const args = new Map<string, Argument>();
  for (const [name, declared] of Object.entries(definition.params)) {
    if (!isRecord(declared)) continue;
    const value = hasOwn(given, name) ? given[name] : undefined;
    const argument = declared.type === "action" ? actionsOf(value ?? declared.default) : valueOf(value, declared.default, scope);
    if (argument !== undefined) args.set(name, argument);
  }
  return args;
}

/** The document writes the actions of a component. A value from the state never becomes one. */
function actionsOf(value: unknown): Argument | undefined {
  if (typeof value !== "object" || value === null || isResolvable(value)) return undefined;
  return { kind: "actions", actions: actionList(value) };
}

function valueOf(given: unknown, standIn: unknown, scope: ArgumentScope): Argument | undefined {
  if (isResolvable(given)) {
    const value = hasOwn(given, "$bind") ? resolvePath(given.$bind as string, scope) : evaluate(given.$expr, scope);
    if (!isNothing(value)) return { kind: "computed", value };
  } else if (!isNothing(given)) {
    return { kind: "written", value: given };
  }
  return isNothing(standIn) ? undefined : { kind: "written", value: standIn };
}

/** Whether two sets of arguments give every parameter the same value, compared by identity. */
export function sameArguments(a: Arguments | undefined, b: Arguments | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  if (a.size !== b.size) return false;
  for (const [name, one] of a) {
    const other = b.get(name);
    if (other === undefined || other.kind !== one.kind) return false;
    if (one.kind === "actions" ? !sameActions(one, other) : !Object.is(one.value, (other as { value: unknown }).value)) return false;
  }
  return true;
}

/** An argument of actions is written, so it is the same for as long as the node is. */
function sameActions(one: Argument & { kind: "actions" }, other: Argument): boolean {
  return other.kind === "actions" && one.actions.length === other.actions.length && one.actions.every((action, index) => action === other.actions[index]);
}

/**
 * The content of `definition` for an instance with these arguments: the choices of its variants
 * merged into the nodes they name, and every parameter replaced by its argument. Throws a
 * `CopiedActionsLimitError` when the actions among them are more than `budget` has left.
 */
export function withArguments(
  definition: UIDLDefinition,
  args: Arguments,
  definitions: Readonly<Record<string, UIDLDefinition>> | undefined,
  budget: CopyBudget,
): UIDLNode {
  return new Binder(args, patchesOf(definition.variants, args), definitions, budget).node(definition);
}

/**
 * An action of a component in which every parameter is replaced by its argument, which is how it
 * runs. `definitions` is not needed: an action holds no instance.
 */
export function actionWithArguments(action: unknown, args: Arguments): unknown {
  return new Binder(args, new Map(), undefined, new CopyBudget()).action(action);
}

/** What the variants of a definition change for these arguments, by the id of the node. */
function patchesOf(variants: UIDLDefinition["variants"], args: Arguments): ReadonlyMap<string, readonly ComponentPatch[]> {
  const patches = new Map<string, ComponentPatch[]>();
  if (!isRecord(variants)) return patches;

  for (const [name, choices] of Object.entries(variants)) {
    const argument = args.get(name);
    if (argument === undefined || argument.kind === "actions") continue;
    const { value } = argument;
    if ((typeof value !== "string" && typeof value !== "boolean") || !isRecord(choices)) continue;
    const choice = hasOwn(choices, String(value)) ? choices[String(value)] : undefined;
    if (!isRecord(choice)) continue;
    for (const [nodeId, patch] of Object.entries(choice)) {
      if (isRecord(patch)) patches.set(nodeId, [...(patches.get(nodeId) ?? []), patch]);
    }
  }
  return patches;
}

function patched(node: UIDLNode, patch: ComponentPatch): UIDLNode {
  return {
    ...node,
    ...(patch.props && { props: { ...node.props, ...patch.props } }),
    ...(patch.style && { style: { ...node.style, ...patch.style } }),
    ...(patch.args && { args: { ...node.args, ...patch.args } }),
    ...(patch.visibility && { visibility: patch.visibility }),
    ...(patch.themeRef !== undefined && { themeRef: patch.themeRef }),
  };
}

/** `record` with each value replaced by what `map` gives for it. An entry that gets `undefined` is left out. */
function mapEntries(record: Record<string, unknown>, map: (value: unknown, key: string) => unknown): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).flatMap(([key, value]) => {
      const next = map(value, key);
      return next === undefined ? [] : [[key, next]];
    }),
  );
}

/** Writes the arguments of one instance into the nodes of its definition. */
class Binder {
  private readonly scope: { param: Record<string, unknown> };
  /** How many JSON values each argument of actions is. */
  private readonly sizes = new Map<string, number>();

  constructor(
    private readonly args: Arguments,
    private readonly patches: ReadonlyMap<string, readonly ComponentPatch[]>,
    private readonly definitions: Readonly<Record<string, UIDLDefinition>> | undefined,
    private readonly budget: CopyBudget,
  ) {
    for (const [name, argument] of args) {
      if (argument.kind === "actions") this.sizes.set(name, budget.weigh(argument.actions));
    }
    this.scope = {
      param: Object.fromEntries([...args].flatMap(([name, argument]) => (argument.kind === "actions" ? [] : [[name, argument.value]]))),
    };
  }

  node(written: UIDLNode): UIDLNode {
    if (!isRecord(written)) return written;
    const node = (this.patches.get(written.id) ?? []).reduce(patched, written);
    const bound: UIDLNode = { ...node };
    if (isRecord(node.props)) bound.props = this.props(node.props);
    if (isRecord(node.args)) bound.args = this.passedOn(node.args, node.componentId);
    if (isRecord(node.events)) bound.events = this.events(node.events);
    if (isRecord(node.visibility) && hasOwn(node.visibility, "condition")) {
      bound.visibility = { ...node.visibility, condition: this.expression(node.visibility.condition) };
    }
    if (isRecord(node.repeat)) bound.repeat = this.repeat(node.repeat);
    if (Array.isArray(node.children)) bound.children = node.children.map((child) => this.node(child));
    if (isRecord(node.slots)) {
      bound.slots = mapEntries(node.slots, (nodes) => (Array.isArray(nodes) ? nodes.map((child) => this.node(child as UIDLNode)) : nodes)) as UIDLNode["slots"];
    }
    return bound;
  }

  /** What a reference to a parameter gives where a value is read, or `undefined` for nothing. */
  private given(path: string): unknown {
    const value = resolvePath(path, this.scope);
    if (isNothing(value)) return undefined;
    const isWritten = this.args.get(path.split(".")[1]!)?.kind === "written";
    return isWritten && !isResolvable(value) ? value : { $expr: { literal: value } };
  }

  /** The actions a value gives when it is a reference to a parameter that holds actions. */
  private actionsAt(value: unknown): readonly unknown[] | undefined {
    const name = paramPathOf(value)?.slice("param.".length);
    const argument = name === undefined ? undefined : this.args.get(name);
    if (name === undefined || argument?.kind !== "actions") return undefined;
    this.budget.take(this.sizes.get(name) ?? 0);
    return argument.actions;
  }

  /** The props of a node. One that reads a parameter without an argument is as if it was not written. */
  private props(props: Record<string, unknown>): Record<string, unknown> {
    return mapEntries(props, (value) => {
      const path = paramPathOf(value);
      if (path !== undefined) return this.given(path);
      return isResolvable(value) ? this.value(value) : value;
    });
  }

  /** The arguments that an instance inside the definition gives to the component it names. */
  private passedOn(args: Record<string, unknown>, componentId: string | undefined): Record<string, unknown> {
    const definition = componentId !== undefined && this.definitions !== undefined && hasOwn(this.definitions, componentId) ? this.definitions[componentId] : undefined;
    const declared: Record<string, unknown> = isRecord(definition?.params) ? definition.params : {};
    return mapEntries(args, (value, name) => {
      const parameter = hasOwn(declared, name) ? declared[name] : undefined;
      const path = paramPathOf(value);
      if (isRecord(parameter) && parameter.type === "action") {
        if (path !== undefined) return this.actionsAt(value) ?? this.given(path);
        return typeof value === "object" && value !== null && !isResolvable(value) ? this.actions(actionList(value)) : undefined;
      }
      if (path !== undefined) return this.given(path);
      return isResolvable(value) ? this.value(value) : value;
    });
  }

  /** The events of a node. An event whose actions are a parameter without an argument does nothing. */
  private events(events: Record<string, unknown>): Record<string, unknown> {
    return mapEntries(events, (value) => {
      if (paramPathOf(value) !== undefined) return this.actionsAt(value);
      return Array.isArray(value) ? this.actions(value) : this.action(value);
    });
  }

  /** A list of actions, in which a parameter that holds actions stands for all of them. */
  private actions(list: readonly unknown[]): unknown[] {
    return list.flatMap((item) => (paramPathOf(item) !== undefined ? (this.actionsAt(item) ?? []) : [this.action(item)]));
  }

  action(action: unknown): unknown {
    if (paramPathOf(action) !== undefined) return { sequence: this.actionsAt(action) ?? [] };
    if (!isRecord(action)) return action;
    return mapEntries(action, (config, kind) => {
      if (kind === "sequence" && Array.isArray(config)) return this.actions(config);
      if (!isRecord(config)) return config;
      return mapEntries(config, (entry, key) => {
        if (FOLLOW_UP_KEYS.has(key)) return this.action(entry);
        if (kind === "if" && key === "condition") return this.expression(entry);
        const path = paramPathOf(entry);
        if (path === undefined) return readsParamsInField(kind, entry) ? this.value(entry) : entry;
        if (PLAIN_ACTION_FIELDS.get(kind)?.includes(key)) return resolvePath(path, this.scope) ?? undefined;
        // A field that gets nothing is as if it was not written, but `setState` always writes a value.
        return this.given(path) ?? (kind === "setState" && key === "value" ? NOTHING : undefined);
      });
    });
  }

  /** A value of an action, however deep a parameter is inside it, or a prop or argument that is an expression. */
  private value(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((item) => this.value(item));
    if (!isRecord(value)) return value;
    const path = paramPathOf(value);
    if (path !== undefined) return this.given(path) ?? NOTHING;
    return mapEntries(value, (entry, key) => (key === "$expr" ? this.expression(entry) : this.value(entry)));
  }

  private repeat(repeat: Record<string, unknown>): Record<string, unknown> {
    const path = paramPathOf(repeat.dataSource);
    return path === undefined ? repeat : { ...repeat, dataSource: resolvePath(path, this.scope) };
  }

  /** An expression in which every read of a parameter is the value it gives. */
  private expression(expr: unknown): unknown {
    if (Array.isArray(expr)) return expr.map((operand) => this.expression(operand));
    if (!isRecord(expr) || hasOwn(expr, "literal")) return expr;
    const path = hasOwn(expr, "$bind") ? expr.$bind : expr.path;
    if (typeof path === "string" && isParamPath(path)) return { literal: resolvePath(path, this.scope) ?? null };
    if (hasOwn(expr, "agg") && typeof expr.over === "string" && isParamPath(expr.over)) {
      return { literal: evaluate(expr as unknown as AggExpr, this.scope) ?? null };
    }
    return mapEntries(expr, (operand) => this.expression(operand));
  }
}
