import { useCallback, useEffect, useMemo, useRef } from "react";
import type { ComponentRegistry, UIDLDocument, UIDLNode } from "../types";
import type { ApiAllowlist } from "../actions/interpreter";
import type { CommandHandler, DownloadHandler, MutationHandler } from "../types/actions";
import { defaultRegistry } from "../registry/registry";
import { buildFlatNodeMap } from "./document";
import {
  applyAddChild,
  applyDeleteNode,
  applyMoveNode,
  applyUpdateNode,
} from "./documentOps";
import { downloadDocumentJson, readDocumentFile, validateDocumentIssues } from "./documentIo";
import { createEditorStore } from "./store";
import {
  isWidgetAllowed,
  type EditorCapabilities,
  type EditorDocumentChangeEvent,
  type EditorEffectBlockedEvent,
  type EditorRevision,
  type EditorRevisionConflictEvent,
} from "./contract";
import { blockEditorEffect, buildGuardedPreviewEffects } from "./effectGuards";

export interface UseControlledEditorOptions {
  initialDocument?: UIDLDocument;
  controlledDocument?: UIDLDocument;
  revision?: EditorRevision;
  onDocumentChange?: (event: EditorDocumentChangeEvent) => void;
  onRevisionConflict?: (event: EditorRevisionConflictEvent) => void;
  registry?: ComponentRegistry;
  capabilities?: EditorCapabilities;
  effectsDisabled?: boolean;
  onEffectBlocked?: (event: EditorEffectBlockedEvent) => void;
  mutationHandler?: MutationHandler;
  commandHandler?: CommandHandler;
  downloadHandler?: DownloadHandler;
  apiAllowlist?: ApiAllowlist;
  onRouteChange?: (route: string | Record<string, unknown>) => void;
}

interface PendingControlledEdit {
  baseRevision: EditorRevision | undefined;
  emittedDocument: UIDLDocument;
}

/** Coordinates controlled/uncontrolled document state, revision conflicts, and guarded preview effects. */
export function useControlledEditor(options: UseControlledEditorOptions) {
  const {
    initialDocument,
    controlledDocument,
    revision,
    onDocumentChange,
    onRevisionConflict,
    registry,
    capabilities,
    effectsDisabled = false,
    onEffectBlocked,
    mutationHandler,
    commandHandler,
    downloadHandler,
    apiAllowlist,
    onRouteChange,
  } = options;

  const isControlled = controlledDocument !== undefined;
  const activeRegistry = registry ?? defaultRegistry;
  const storeSeed = isControlled ? null : initialDocument;
  const useStore = useMemo(() => createEditorStore(storeSeed ?? undefined), [storeSeed]);
  const state = useStore();

  const pendingEditRef = useRef<PendingControlledEdit | null>(null);
  const lastRevisionRef = useRef<EditorRevision | undefined>(revision);

  const activeDocument = isControlled ? controlledDocument : state.document;
  const activeFlatNodeMap = useMemo(
    () => (isControlled ? buildFlatNodeMap(controlledDocument.root) : state.flatNodeMap),
    [isControlled, controlledDocument, state.flatNodeMap],
  );
  const selectedNodeId =
    state.selectedNodeId && activeFlatNodeMap.has(state.selectedNodeId)
      ? state.selectedNodeId
      : null;
  const selectedNode = selectedNodeId ? activeFlatNodeMap.get(selectedNodeId) ?? null : null;

  useEffect(() => {
    useStore.getState().setValidationErrors(validateDocumentIssues(activeDocument));
  }, [activeDocument, useStore]);

  useEffect(() => {
    if (!isControlled || !controlledDocument) {
      pendingEditRef.current = null;
      lastRevisionRef.current = revision;
      return;
    }
    const pending = pendingEditRef.current;
    if (pending) {
      const revisionAdvanced = revision !== pending.baseRevision;
      const diverged = controlledDocument !== pending.emittedDocument;
      if (revisionAdvanced && diverged) {
        onRevisionConflict?.({
          expectedRevision: pending.baseRevision ?? lastRevisionRef.current ?? "",
          currentRevision: revision,
          document: controlledDocument,
        });
      }
      if (!diverged || revisionAdvanced) pendingEditRef.current = null;
    }
    lastRevisionRef.current = revision;
  }, [isControlled, controlledDocument, revision, onRevisionConflict]);

  const emitChange = useCallback(
    (nextDocument: UIDLDocument) => {
      pendingEditRef.current = { baseRevision: revision, emittedDocument: nextDocument };
      onDocumentChange?.({ document: nextDocument, baseRevision: revision });
    },
    [onDocumentChange, revision],
  );

  const handleSelectWidget = useCallback(
    (widgetType: string) => {
      if (!selectedNodeId || !isWidgetAllowed(widgetType, activeRegistry, capabilities)) return;
      const parentNode = activeFlatNodeMap.get(selectedNodeId);
      if (!parentNode || !(activeRegistry.get(parentNode.type)?.acceptsChildren ?? true)) return;
      if (!isControlled) {
        useStore.getState().addChild(selectedNodeId, widgetType);
        return;
      }
      const added = applyAddChild({ document: activeDocument, flatNodeMap: activeFlatNodeMap, parentId: selectedNodeId, childType: widgetType });
      if (added) emitChange(added.document);
    },
    [selectedNodeId, activeRegistry, capabilities, activeFlatNodeMap, isControlled, useStore, activeDocument, emitChange],
  );

  const handleUpdateNode = useCallback(
    (nodeId: string, changes: Partial<UIDLNode>) => {
      if (!isControlled) return useStore.getState().updateNode(nodeId, changes);
      const next = applyUpdateNode(activeDocument, activeFlatNodeMap, nodeId, changes);
      if (next) emitChange(next);
    },
    [isControlled, useStore, activeDocument, activeFlatNodeMap, emitChange],
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      if (!isControlled) return useStore.getState().deleteNode(nodeId);
      const deleted = applyDeleteNode({ document: activeDocument, flatNodeMap: activeFlatNodeMap, nodeId, selectedNodeId });
      if (!deleted) return;
      useStore.getState().selectNode(deleted.selectedNodeId);
      emitChange(deleted.document);
    },
    [isControlled, useStore, activeDocument, activeFlatNodeMap, selectedNodeId, emitChange],
  );

  const handleMoveNode = useCallback(
    (nodeId: string, targetParentId: string, index?: number) => {
      if (!isControlled) return useStore.getState().moveNode(nodeId, targetParentId, index);
      const next = applyMoveNode({ document: activeDocument, flatNodeMap: activeFlatNodeMap, nodeId, targetParentId, index });
      if (next) emitChange(next);
    },
    [isControlled, useStore, activeDocument, activeFlatNodeMap, emitChange],
  );

  const handleSave = useCallback(() => {
    if (effectsDisabled) return blockEditorEffect({ effect: "save", onEffectBlocked });
    downloadDocumentJson(activeDocument);
  }, [effectsDisabled, onEffectBlocked, activeDocument]);

  const handleLoad = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      if (effectsDisabled) {
        blockEditorEffect({ effect: "load", onEffectBlocked });
        event.target.value = "";
        return;
      }
      const file = event.target.files?.[0];
      if (!file) return;
      readDocumentFile({
        file,
        onValid: (next) => (isControlled ? emitChange(next) : useStore.getState().setDocument(next)),
        onInvalid: (issues) => useStore.getState().setValidationErrors(issues),
      });
      event.target.value = "";
    },
    [effectsDisabled, onEffectBlocked, isControlled, emitChange, useStore],
  );

  const previewEffects = useMemo(
    () =>
      buildGuardedPreviewEffects({
        mutationHandler,
        commandHandler,
        downloadHandler,
        apiAllowlist,
        onRouteChange,
        capabilities,
        effectsDisabled,
        onEffectBlocked,
      }),
    [mutationHandler, commandHandler, downloadHandler, apiAllowlist, onRouteChange, capabilities, effectsDisabled, onEffectBlocked],
  );

  return {
    state,
    isControlled,
    activeDocument,
    activeRegistry,
    selectedNodeId,
    selectedNode,
    canUndo: isControlled ? false : state.canUndo,
    canRedo: isControlled ? false : state.canRedo,
    previewEffects,
    handleSelectWidget,
    handleUpdateNode,
    handleDeleteNode,
    handleMoveNode,
    handleSave,
    handleLoad,
  };
}
