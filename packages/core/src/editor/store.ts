import { create } from "zustand";
import type { UIDLDocument, UIDLNode } from "../types";
import { buildFlatNodeMap, findParentId, removeChildFromNode } from "./document";

export interface EditorStore {
  document: UIDLDocument;
  flatNodeMap: Map<string, UIDLNode>;
  history: { past: UIDLDocument[]; future: UIDLDocument[] };
  selectedNodeId: string | null;
  hoveredNodeId: string | null;
  activeBreakpoint: string;
  themeMode: "light" | "dark";
  panelVisibility: {
    palette: boolean;
    layers: boolean;
    properties: boolean;
    style: boolean;
  };
  validationErrors: Array<{ path: string; message: string; severity: "error" | "warning" }>;
  isDirty: boolean;
  canUndo: boolean;
  canRedo: boolean;

  selectNode: (nodeId: string | null) => void;
  hoverNode: (nodeId: string | null) => void;
  updateNode: (nodeId: string, changes: Partial<UIDLNode>) => void;
  addChild: (parentId: string, childType: string, index?: number) => void;
  deleteNode: (nodeId: string) => void;
  moveNode: (nodeId: string, targetParentId: string, index?: number) => void;
  setBreakpoint: (breakpoint: string) => void;
  setThemeMode: (mode: "light" | "dark") => void;
  togglePanel: (panel: keyof EditorStore["panelVisibility"]) => void;
  setDocument: (document: UIDLDocument) => void;
  setValidationErrors: (errors: Array<{ path: string; message: string; severity: "error" | "warning" }>) => void;
  markClean: () => void;
  undo: () => void;
  redo: () => void;
}

/**
 * The document is the one source of the tree. `flatNodeMap` is built from it again after every
 * change, so that it holds the very nodes the document holds: a map kept up beside the tree went
 * out of step with it, and a change made through a node it held undid the changes under that node.
 */
export function createEditorStore(initialDocument?: UIDLDocument) {
  const startDocument = initialDocument ?? createEmptyDocument();

  return create<EditorStore>()((set, get) => {
    /** Makes `root` the root of the document, as one step that `undo` takes back. */
    const commit = (root: UIDLNode, also: Partial<EditorStore> = {}) => {
      const { document, history } = get();
      set({
        document: { ...document, root },
        flatNodeMap: buildFlatNodeMap(root),
        history: { past: [...history.past, document], future: [] },
        isDirty: true,
        canUndo: true,
        canRedo: false,
        ...also,
      });
    };

    return {
      document: startDocument,
      flatNodeMap: buildFlatNodeMap(startDocument.root),
      history: { past: [], future: [] },
      selectedNodeId: null,
      hoveredNodeId: null,
      activeBreakpoint: "base",
      themeMode: "light",
      panelVisibility: {
        palette: true,
        layers: true,
        properties: true,
        style: true,
      },
      validationErrors: [],
      isDirty: false,
      canUndo: false,
      canRedo: false,

      selectNode: (nodeId) => set({ selectedNodeId: nodeId }),

      hoverNode: (nodeId) => set({ hoveredNodeId: nodeId }),

      updateNode: (nodeId, changes) => {
        const { document, flatNodeMap } = get();
        if (!flatNodeMap.has(nodeId)) return;

        commit(replaceNode(document.root, nodeId, (node) => ({ ...node, ...changes })));
      },

      addChild: (parentId, childType, index) => {
        const { document, flatNodeMap } = get();
        if (!flatNodeMap.has(parentId)) return;

        const newChild: UIDLNode = {
          id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          type: childType,
          props: {},
          style: {},
          children: [],
        };

        commit(replaceNode(document.root, parentId, (parent) => withChildAt(parent, newChild, index)), {
          selectedNodeId: newChild.id,
        });
      },

      deleteNode: (nodeId) => {
        const { document, flatNodeMap, selectedNodeId } = get();
        const node = flatNodeMap.get(nodeId);
        if (!node || nodeId === document.root.id) return;

        const parentId = findParentId(flatNodeMap, nodeId);
        if (!parentId) return;

        // A selection on the node or under it would name a node the document no longer holds.
        const selectionGoes = selectedNodeId !== null && buildFlatNodeMap(node).has(selectedNodeId);
        commit(replaceNode(document.root, parentId, (parent) => removeChildFromNode(parent, nodeId)), {
          selectedNodeId: selectionGoes ? parentId : selectedNodeId,
        });
      },

      moveNode: (nodeId, targetParentId, index) => {
        const { document, flatNodeMap } = get();
        const node = flatNodeMap.get(nodeId);
        const currentParentId = findParentId(flatNodeMap, nodeId);
        if (!node || !currentParentId || !flatNodeMap.has(targetParentId)) return;

        // Moved into itself or into a node under it, the node would take itself and all it holds
        // out of the document.
        if (buildFlatNodeMap(node).has(targetParentId)) return;

        const withoutNode = replaceNode(document.root, currentParentId, (parent) => removeChildFromNode(parent, nodeId));
        commit(replaceNode(withoutNode, targetParentId, (parent) => withChildAt(parent, node, index)));
      },

      setBreakpoint: (breakpoint) => set({ activeBreakpoint: breakpoint }),

      setThemeMode: (mode) => set({ themeMode: mode }),

      togglePanel: (panel) =>
        set((state) => ({
          panelVisibility: {
            ...state.panelVisibility,
            [panel]: !state.panelVisibility[panel],
          },
        })),

      setDocument: (document) => {
        const flatNodeMap = buildFlatNodeMap(document.root);
        set({
          document,
          flatNodeMap,
          history: { past: [], future: [] },
          isDirty: false,
          selectedNodeId: null,
          canUndo: false,
          canRedo: false,
        });
      },

      setValidationErrors: (errors) => set({ validationErrors: errors }),

      markClean: () => set({ isDirty: false }),

      undo: () => {
        const { history, document } = get();
        const previous = history.past[history.past.length - 1];
        if (!previous) return;

        const newPast = history.past.slice(0, -1);
        const newFlatNodeMap = buildFlatNodeMap(previous.root);

        set({
          document: previous,
          flatNodeMap: newFlatNodeMap,
          history: { past: newPast, future: [document, ...history.future] },
          selectedNodeId: null,
          isDirty: true,
          canUndo: newPast.length > 0,
          canRedo: true,
        });
      },

      redo: () => {
        const { history, document } = get();
        const [next, ...restFuture] = history.future;
        if (!next) return;

        const newFlatNodeMap = buildFlatNodeMap(next.root);

        set({
          document: next,
          flatNodeMap: newFlatNodeMap,
          history: { past: [...history.past, document], future: restFuture },
          selectedNodeId: null,
          isDirty: true,
          canUndo: true,
          canRedo: restFuture.length > 0,
        });
      },
    };
  });
}

function createEmptyDocument(): UIDLDocument {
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
 * The tree with the node `id` replaced by what `change` makes of it. Only the nodes on the path
 * to that node are copied: every other node is the one the tree held, so what did not change
 * keeps its identity.
 */
function replaceNode(node: UIDLNode, id: string, change: (found: UIDLNode) => UIDLNode): UIDLNode {
  if (node.id === id) return change(node);

  const children = node.children && replaceAmong(node.children, id, change);
  const slots = node.slots && replaceInSlots(node.slots, id, change);
  if (children === node.children && slots === node.slots) return node;

  const copy = { ...node };
  if (children !== node.children) copy.children = children;
  if (slots !== node.slots) copy.slots = slots;
  return copy;
}

function replaceAmong(nodes: UIDLNode[], id: string, change: (found: UIDLNode) => UIDLNode): UIDLNode[] {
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

/** The node with `child` among its children at `index`, or after the last of them. */
function withChildAt(parent: UIDLNode, child: UIDLNode, index: number | undefined): UIDLNode {
  const children = [...(parent.children ?? [])];
  children.splice(index ?? children.length, 0, child);
  return { ...parent, children };
}
