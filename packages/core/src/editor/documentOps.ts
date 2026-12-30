import type { UIDLDocument, UIDLNode } from "../types";
import { buildFlatNodeMap, findParentId, removeChildFromNode } from "./document";

export function createEmptyDocument(): UIDLDocument {
  return {
    version: "1.0.0",
    id: "empty-document",
    name: "Untitled",
    root: {
      id: "root",
      type: "Container",
      props: {},
      style: {},
      children: [],
    },
  };
}

/**
 * Returns the tree with node `id` replaced by `change(found)`. Only nodes on
 * the path to `id` are copied so untouched subtrees preserve identity.
 */
export function replaceNode(
  node: UIDLNode,
  id: string,
  change: (found: UIDLNode) => UIDLNode,
): UIDLNode {
  if (node.id === id) return change(node);

  const children = node.children && replaceAmong(node.children, id, change);
  const slots = node.slots && replaceInSlots(node.slots, id, change);
  if (children === node.children && slots === node.slots) return node;

  const copy = { ...node };
  if (children !== node.children) copy.children = children;
  if (slots !== node.slots) copy.slots = slots;
  return copy;
}

function replaceAmong(
  nodes: UIDLNode[],
  id: string,
  change: (found: UIDLNode) => UIDLNode,
): UIDLNode[] {
  let changed = false;
  const next = nodes.map((node) => {
    const replaced = replaceNode(node, id, change);
    if (replaced !== node) changed = true;
    return replaced;
  });
  return changed ? next : nodes;
}

function replaceInSlots(
  slots: Record<string, UIDLNode[]>,
  id: string,
  change: (found: UIDLNode) => UIDLNode,
): Record<string, UIDLNode[]> {
  const entries = Object.entries(slots);
  const next = entries.map(([name, nodes]) => [name, replaceAmong(nodes, id, change)] as const);
  const changed = next.some(([, nodes], index) => nodes !== entries[index][1]);
  return changed ? Object.fromEntries(next) : slots;
}

/** Returns `parent` with `child` inserted at `index`, or appended if omitted. */
export function withChildAt(
  parent: UIDLNode,
  child: UIDLNode,
  index: number | undefined,
): UIDLNode {
  const children = [...(parent.children ?? [])];
  children.splice(index ?? children.length, 0, child);
  return { ...parent, children };
}

export function applyUpdateNode(
  document: UIDLDocument,
  flatNodeMap: Map<string, UIDLNode>,
  nodeId: string,
  changes: Partial<UIDLNode>,
): UIDLDocument | null {
  if (!flatNodeMap.has(nodeId)) return null;
  const root = replaceNode(document.root, nodeId, (node) => ({ ...node, ...changes }));
  return { ...document, root };
}

export interface AddChildResult {
  document: UIDLDocument;
  nodeId: string;
}

export function applyAddChild(options: {
  document: UIDLDocument;
  flatNodeMap: Map<string, UIDLNode>;
  parentId: string;
  childType: string;
  index?: number;
}): AddChildResult | null {
  const { document, flatNodeMap, parentId, childType, index } = options;
  if (!flatNodeMap.has(parentId)) return null;

  const newChild: UIDLNode = {
    id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    type: childType,
    props: {},
    style: {},
    children: [],
  };

  const root = replaceNode(document.root, parentId, (parent) =>
    withChildAt(parent, newChild, index),
  );
  return { document: { ...document, root }, nodeId: newChild.id };
}

export interface DeleteNodeResult {
  document: UIDLDocument;
  selectedNodeId: string | null;
}

export function applyDeleteNode(options: {
  document: UIDLDocument;
  flatNodeMap: Map<string, UIDLNode>;
  nodeId: string;
  selectedNodeId: string | null;
}): DeleteNodeResult | null {
  const { document, flatNodeMap, nodeId, selectedNodeId } = options;
  const node = flatNodeMap.get(nodeId);
  if (!node || nodeId === document.root.id) return null;

  const parentId = findParentId(flatNodeMap, nodeId);
  if (!parentId) return null;

  const selectionGoes = selectedNodeId !== null && buildFlatNodeMap(node).has(selectedNodeId);
  const root = replaceNode(document.root, parentId, (parent) =>
    removeChildFromNode(parent, nodeId),
  );
  return {
    document: { ...document, root },
    selectedNodeId: selectionGoes ? parentId : selectedNodeId,
  };
}

export function applyMoveNode(options: {
  document: UIDLDocument;
  flatNodeMap: Map<string, UIDLNode>;
  nodeId: string;
  targetParentId: string;
  index?: number;
}): UIDLDocument | null {
  const { document, flatNodeMap, nodeId, targetParentId, index } = options;
  const node = flatNodeMap.get(nodeId);
  const currentParentId = findParentId(flatNodeMap, nodeId);
  if (!node || !currentParentId || !flatNodeMap.has(targetParentId)) return null;

  if (buildFlatNodeMap(node).has(targetParentId)) return null;

  const withoutNode = replaceNode(document.root, currentParentId, (parent) =>
    removeChildFromNode(parent, nodeId),
  );
  const root = replaceNode(withoutNode, targetParentId, (parent) =>
    withChildAt(parent, node, index),
  );
  return { ...document, root };
}
