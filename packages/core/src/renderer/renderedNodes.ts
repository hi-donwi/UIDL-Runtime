import type { UIDLNode } from "../types";
import { ERROR_CODES } from "../errors/errors";
import { hasOwn } from "../utils/hasOwn";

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
}

const OUTSIDE_DEFINITIONS: readonly string[] = [];

/**
 * How many nodes `root` renders once every instance is expanded and every `repeat` has its items.
 * It stops above `limit` and returns the count so far, so its cost is bounded by the limit and
 * not by what the document describes.
 *
 * A node that a condition may hide is counted, and so is one the runtime leaves out, so that the
 * answer does not change with the state. It reads a document that has not been validated.
 */
export function countRenderedNodes(root: unknown, { definitions, data }: RenderedNodesInput, limit: number): number {
  let count = 0;
  const waiting: Waiting[] = [{ node: root, times: 1, stack: OUTSIDE_DEFINITIONS }];

  const enter = (nodes: unknown, times: number, stack: readonly string[]) => {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) waiting.push({ node, times, stack });
  };

  while (count <= limit) {
    const next = waiting.pop();
    if (next === undefined) break;
    const { node, times, stack } = next;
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

    // A custom node renders neither a `repeat` nor slots.
    const type = definition ? definition.type : node.type;
    const isCustom = type === "custom" || type === "slot";
    const items = isCustom ? 1 : itemCountOf(node.repeat ?? definition?.repeat, data);
    count += times * Math.max(items, 1);
    if (items === 0) continue;

    // What an instance gives takes the place of what its definition holds (`instantiateComponent`).
    const below = times * items;
    if (node.children !== undefined && node.children !== null) enter(node.children, below, stack);
    else enter(definition?.children, below, ownStack);

    if (isCustom) continue;
    const given = isObject(node.slots) ? node.slots : {};
    for (const nodes of Object.values(given)) enter(nodes, below, stack);
    if (isObject(definition?.slots)) {
      for (const [name, nodes] of Object.entries(definition.slots)) {
        if (!hasOwn(given, name)) enter(nodes, below, ownStack);
      }
    }
  }
  return count;
}

/** How often a node with this `repeat` is rendered: once when there is no list to repeat it over. */
function itemCountOf(repeat: unknown, data: Record<string, unknown> | undefined): number {
  if (!isObject(repeat)) return 1;
  const source = repeat.dataSource;
  const items = typeof source === "string" && data !== undefined && hasOwn(data, source) ? data[source] : source;
  return Array.isArray(items) ? items.length : 1;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
