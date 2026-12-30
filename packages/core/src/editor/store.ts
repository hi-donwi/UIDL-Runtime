import { create } from "zustand";
import type { UIDLDocument, UIDLNode } from "../types";
import { buildFlatNodeMap } from "./document";
import {
  applyAddChild,
  applyDeleteNode,
  applyMoveNode,
  applyUpdateNode,
  createEmptyDocument,
} from "./documentOps";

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
    /** Makes `nextDocument` the current document as one undoable step. */
    const commit = (nextDocument: UIDLDocument, also: Partial<EditorStore> = {}) => {
      const { document, history } = get();
      set({
        document: nextDocument,
        flatNodeMap: buildFlatNodeMap(nextDocument.root),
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
        const nextDocument = applyUpdateNode(document, flatNodeMap, nodeId, changes);
        if (nextDocument) commit(nextDocument);
      },

      addChild: (parentId, childType, index) => {
        const { document, flatNodeMap } = get();
        const added = applyAddChild({ document, flatNodeMap, parentId, childType, index });
        if (added) commit(added.document, { selectedNodeId: added.nodeId });
      },

      deleteNode: (nodeId) => {
        const { document, flatNodeMap, selectedNodeId } = get();
        const deleted = applyDeleteNode({ document, flatNodeMap, nodeId, selectedNodeId });
        if (deleted) commit(deleted.document, { selectedNodeId: deleted.selectedNodeId });
      },

      moveNode: (nodeId, targetParentId, index) => {
        const { document, flatNodeMap } = get();
        const nextDocument = applyMoveNode({ document, flatNodeMap, nodeId, targetParentId, index });
        if (nextDocument) commit(nextDocument);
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
        set({
          document,
          flatNodeMap: buildFlatNodeMap(document.root),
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
        set({
          document: previous,
          flatNodeMap: buildFlatNodeMap(previous.root),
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

        set({
          document: next,
          flatNodeMap: buildFlatNodeMap(next.root),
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
