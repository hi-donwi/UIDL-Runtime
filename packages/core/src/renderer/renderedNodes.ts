import type { UIDLDefinition, UIDLNode } from "../types";
import { ERROR_CODES } from "../errors/errors";
import { hasOwn } from "../utils/hasOwn";
import { argumentsOf, paramPathOf, withArguments } from "./componentParams";
import { CopyBudget } from "./copyBudget";
import { repeatItemLocal } from "./repeatItems";

/**
 * How many nodes a document may render unless the host sets another limit. A definition can hold
 * instances of other definitions, and a repeated node can hold repeated nodes, so what a document
 * renders grows as a power of what it holds.
 */
export const DEFAULT_MAX_RENDERED_NODE_COUNT = 100_000;

/** Raised for a document that would render more nodes than the host allows. */
export class RenderedNodeLimitError extends Error {
  readonly code = ERROR_CODES.RENDER;

  constructor(limit: number) {
    super(`[uidl-runtime] The document renders more than ${limit} nodes (maxRenderedNodeCount)`);
    this.name = "RenderedNodeLimitError";
  }
}

export interface RenderedNodesInput {
  definitions: Record<string, unknown> | undefined;
  /** The `data` scope, or the data sources of a document that is not being rendered. */
  data: Record<string, unknown> | undefined;
  /** What the arguments of components read besides the data. Only a document that repeats over one needs it. */
  state?: Record<string, unknown>;
  session?: Record<string, unknown>;
  /**
   * Makes every instance with its arguments, also where the count does not depend on them, and so
   * finds the document whose components are given too many actions before it renders.
   */
  makesInstances?: boolean;
}

/** Throws a `RenderedNodeLimitError` for a tree that renders more than `limit` nodes. */
export function assertRenderedNodeCount(root: UIDLNode, input: RenderedNodesInput, limit = DEFAULT_MAX_RENDERED_NODE_COUNT): void {
  if (countRenderedNodes(root, input, limit) > limit) throw new RenderedNodeLimitError(limit);
}

/** A node still to be counted: how often it is rendered, and the definitions it was written in. */
interface Waiting {
  node: unknown;
  times: number;
  stack: readonly string[];
  /** The rows it is inside of, where they are counted one by one. */
  local: Record<string, unknown> | undefined;
}

const OUTSIDE_DEFINITIONS: readonly string[] = [];

/**
 * Whether a definition repeats a node over a parameter. How many nodes the document renders then
 * depends on the arguments, which can read the state and the row they stand in.
 */
export function repeatsOverParam(definitions: Record<string, unknown> | undefined): boolean {
  const waiting: unknown[] = Object.values(definitions ?? {});
  while (waiting.length > 0) {
    const node = waiting.pop();
    if (!isObject(node)) continue;
    if (isObject(node.repeat) && paramPathOf(node.repeat.dataSource) !== undefined) return true;
    for (const nodes of [node.children, ...Object.values(isObject(node.slots) ? node.slots : {})]) {
      if (Array.isArray(nodes)) waiting.push(...(nodes as unknown[]));
    }
  }
  return false;
}

/** Whether a definition takes actions, which the components of the document can then hand on. */
export function takesActions(definitions: Record<string, unknown> | undefined): boolean {
  return Object.values(definitions ?? {}).some(
    (definition) =>
      isObject(definition) &&
      isObject(definition.params) &&
      Object.values(definition.params).some((param) => isObject(param) && param.type === "action"),
  );
}

/**
 * How many nodes `root` renders once every instance is expanded and every `repeat` has its items.
 * It stops above `limit` and returns the count so far, so its cost is bounded by the limit and
 * not by what the document describes.
 *
 * A node that a condition may hide is counted, and so is one the runtime leaves out, so that the
 * answer does not change with the state. It reads a document that has not been validated.
 *
 * The rows of a repeat hold the same nodes, so they are counted at once. Only in a document that
 * repeats over a parameter they can differ, and are counted one by one, as they are for
 * `makesInstances`. That makes the instances, so it throws a `CopiedActionsLimitError` where rendering them would.
 */
export function countRenderedNodes(root: unknown, { definitions, data, state, session, makesInstances = false }: RenderedNodesInput, limit: number): number {
  let count = 0;
  const waiting: Waiting[] = [{ node: root, times: 1, stack: OUTSIDE_DEFINITIONS, local: undefined }];
  const rowsDiffer = makesInstances || repeatsOverParam(definitions);
  const budget = new CopyBudget();

  while (count <= limit) {
    const next = waiting.pop();
    if (next === undefined) break;
    const { node, times, stack, local } = next;
    if (!isObject(node)) continue;

    let definition: Record<string, unknown> | undefined;
    let ownStack = stack;
    if (typeof node.componentId === "string" && node.componentId !== "") {
      const found = definitions !== undefined && hasOwn(definitions, node.componentId) ? definitions[node.componentId] : undefined;
      if (!isObject(found) || stack.includes(node.componentId)) {
        count += times;
        continue;
      }
      definition = found;
      ownStack = [...stack, node.componentId];
    }

    /** The definition as an instance gets it, with the arguments it gives where it has these rows. */
    const contentFor = (rowLocal: Record<string, unknown> | undefined): Record<string, unknown> | undefined => {
      if (!rowsDiffer || definition === undefined) return definition;
      const component = definition as unknown as UIDLDefinition;
      const args = argumentsOf(component, node as unknown as UIDLNode, { local: rowLocal, state, session, data });
      return args ? { ...withArguments(component, args, definitions as Record<string, UIDLDefinition>, budget) } : definition;
    };

    /** The nodes inside `node`, each rendered `below` times. */
    const enterContent = (content: Record<string, unknown> | undefined, below: number, rowLocal: Record<string, unknown> | undefined) => {
      const enter = (nodes: unknown, nodesStack: readonly string[]) => {
        if (!Array.isArray(nodes)) return;
        for (const inside of nodes) waiting.push({ node: inside, times: below, stack: nodesStack, local: rowLocal });
      };

      // What an instance gives takes the place of what its definition holds (`instantiateComponent`).
      if (node.children !== undefined && node.children !== null) enter(node.children, stack);
      else enter(content?.children, ownStack);

      if (isCustom) return;
      const given = isObject(node.slots) ? node.slots : {};
      for (const nodes of Object.values(given)) enter(nodes, stack);
      if (isObject(content?.slots)) {
        for (const [name, nodes] of Object.entries(content.slots)) {
          if (!hasOwn(given, name)) enter(nodes, ownStack);
        }
      }
    };

    // A custom node renders neither a `repeat` nor slots.
    const type = definition ? definition.type : node.type;
    const isCustom = type === "custom" || type === "slot";
    const content = contentFor(local);
    const repeat = isCustom ? undefined : (node.repeat ?? content?.repeat);
    const rows = rowsOf(repeat, data);
    count += times * Math.max(rows?.length ?? 1, 1);

    if (rows === undefined) {
      enterContent(content, times, local);
    } else if (!rowsDiffer) {
      if (rows.length > 0) enterContent(content, times * rows.length, local);
    } else {
      const itemName = isObject(repeat) && typeof repeat.itemName === "string" ? repeat.itemName : "item";
      for (const [index, row] of rows.entries()) {
        // Each node that waits is rendered at least once, so there is no need to look inside it.
        if (count + waiting.length > limit) return count + waiting.length;
        const rowLocal = repeatItemLocal(local, itemName, row, index);
        enterContent(node.repeat === undefined ? content : contentFor(rowLocal), times, rowLocal);
      }
    }
  }
  return count;
}

/** The rows a `repeat` renders its node for, or `undefined` when there is no list to repeat it over. */
function rowsOf(repeat: unknown, data: Record<string, unknown> | undefined): unknown[] | undefined {
  if (!isObject(repeat)) return undefined;
  const source = repeat.dataSource;
  const items = typeof source === "string" && data !== undefined && hasOwn(data, source) ? data[source] : source;
  return Array.isArray(items) ? items : undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
