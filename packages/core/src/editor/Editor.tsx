import { useMemo, useRef, useState } from "react";
import type { ComponentRegistry, UIDLDocument } from "../types";
import { createDocumentState } from "../state/createDocumentState";
import { Canvas } from "./Canvas";
import { WidgetPalette } from "./WidgetPalette";
import { LayerTree } from "./LayerTree";
import { PropertyPanel } from "./PropertyPanel";
import { StylePanel } from "./StylePanel";
import { ValidationStatus } from "./ValidationStatus";
import type { ApiAllowlist } from "../actions/interpreter";
import type { CommandHandler, DownloadHandler, MutationHandler } from "../types/actions";
import type {
  EditorCapabilities,
  EditorDocumentChangeEvent,
  EditorEffectBlockedEvent,
  EditorRevision,
  EditorRevisionConflictEvent,
} from "./contract";
import { useControlledEditor } from "./useControlledEditor";

export interface EditorProps {
  /** Initial document for uncontrolled mode. Ignored once `document` is passed. */
  initialDocument?: UIDLDocument;
  /** Controlled UIDL document owned by the host. */
  document?: UIDLDocument;
  /** External optimistic revision token paired with `document`. */
  revision?: EditorRevision;
  /** Emitted on edits in controlled mode with `{ document, baseRevision }`. */
  onDocumentChange?: (event: EditorDocumentChangeEvent) => void;
  /** Emitted when an external revision diverges from an in-flight local edit. */
  onRevisionConflict?: (event: EditorRevisionConflictEvent) => void;
  /** Optional host-provided component registry. Defaults to `defaultRegistry`. */
  registry?: ComponentRegistry;
  /** Optional allowlist of permitted widgets, sections, and host commands. */
  capabilities?: EditorCapabilities;
  /** When true, outbound preview and file effects are disabled fail-closed. */
  effectsDisabled?: boolean;
  /** Diagnostic hook called whenever an effect is blocked by policy or preview mode. */
  onEffectBlocked?: (event: EditorEffectBlockedEvent) => void;
  /** Host-owned handler for live-preview `mutate` actions; unset means mutations are disabled. */
  mutationHandler?: MutationHandler;
  /** Host-owned handler for live-preview `command` actions; unset means commands are disabled. */
  commandHandler?: CommandHandler;
  /** Host-owned handler for live-preview `download` actions; unset means downloads are disabled. */
  downloadHandler?: DownloadHandler;
  /** Hosts the live preview's `api` actions are allowed to call; unset means they're disabled. */
  apiAllowlist?: ApiAllowlist;
  /** Max `api` response body size in bytes before the request is aborted. Default 5MB. */
  apiMaxResponseBytes?: number;
  /** Max number of `api` actions to run concurrently; further calls fail fast. Default 6. */
  apiMaxConcurrentCalls?: number;
  /** Host-owned navigation handler for preview `navigate` actions. */
  onRouteChange?: (route: string | Record<string, unknown>) => void;
  className?: string;
}

export function Editor({
  initialDocument,
  document: controlledDocument,
  revision,
  onDocumentChange,
  onRevisionConflict,
  registry,
  capabilities,
  effectsDisabled,
  onEffectBlocked,
  mutationHandler,
  commandHandler,
  downloadHandler,
  apiAllowlist,
  apiMaxResponseBytes,
  apiMaxConcurrentCalls,
  onRouteChange,
  className,
}: EditorProps) {
  const [activeTab, setActiveTab] = useState<"properties" | "style">("properties");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const editor = useControlledEditor({
    initialDocument,
    controlledDocument,
    revision,
    onDocumentChange,
    onRevisionConflict,
    registry,
    capabilities,
    effectsDisabled,
    onEffectBlocked,
    mutationHandler,
    commandHandler,
    downloadHandler,
    apiAllowlist,
    onRouteChange,
  });

  const { state, activeDocument, activeRegistry, selectedNodeId, selectedNode, previewEffects } = editor;
  const useDocumentState = useMemo(
    () => createDocumentState(activeDocument.state),
    [activeDocument.state],
  );
  const documentState = useDocumentState();

  return (
    <div
      className={`flex h-screen w-full flex-col bg-background text-text-primary ${
        state.themeMode === "dark" ? "dark" : ""
      } ${className ?? ""}`}
    >
      <header className="flex items-center justify-between border-b border-border px-4 py-2">
        <div className="flex items-center gap-4">
          <h1 className="text-lg font-semibold">uidl-runtime</h1>
          <span className="text-sm text-text-secondary">Editor</span>
        </div>
        <div className="flex items-center gap-4">
          <ValidationStatus errors={state.validationErrors} />
          <div className="flex items-center gap-1">
            <button
              onClick={state.undo}
              disabled={!editor.canUndo}
              className="rounded-md border border-border px-2 py-1 text-xs disabled:opacity-50"
            >
              Undo
            </button>
            <button
              onClick={state.redo}
              disabled={!editor.canRedo}
              className="rounded-md border border-border px-2 py-1 text-xs disabled:opacity-50"
            >
              Redo
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={editor.handleSave}
              className="rounded-md border border-border px-2 py-1 text-xs"
            >
              Save
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="rounded-md border border-border px-2 py-1 text-xs"
            >
              Load
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={editor.handleLoad}
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-text-secondary">Breakpoint:</label>
            <select
              value={state.activeBreakpoint}
              onChange={(e) => state.setBreakpoint(e.target.value)}
              className="rounded-md border border-border bg-surface px-2 py-1 text-sm text-text-primary"
            >
              <option value="base">Base</option>
              <option value="sm">SM</option>
              <option value="md">MD</option>
              <option value="lg">LG</option>
              <option value="xl">XL</option>
              <option value="2xl">2XL</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-text-secondary">Theme:</label>
            <select
              value={state.themeMode}
              onChange={(e) => state.setThemeMode(e.target.value as "light" | "dark")}
              className="rounded-md border border-border bg-surface px-2 py-1 text-sm text-text-primary"
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>
        </div>
      </header>
      <div className="flex flex-1 overflow-hidden">
        <aside className="w-64 flex-shrink-0">
          <WidgetPalette
            onSelectWidget={editor.handleSelectWidget}
            selectedNodeId={selectedNodeId}
            registry={activeRegistry}
            capabilities={capabilities}
          />
        </aside>
        <aside className="w-64 flex-shrink-0">
          <LayerTree
            root={activeDocument.root}
            selectedNodeId={selectedNodeId}
            hoveredNodeId={state.hoveredNodeId}
            onSelectNode={state.selectNode}
            onHoverNode={state.hoverNode}
            onMoveNode={editor.handleMoveNode}
          />
        </aside>
        <main className="flex-1 overflow-hidden">
          <Canvas
            document={activeDocument}
            selectedNodeId={selectedNodeId}
            hoveredNodeId={state.hoveredNodeId}
            onSelectNode={state.selectNode}
            onHoverNode={state.hoverNode}
            themeMode={state.themeMode}
            stateStore={documentState}
            dataSources={activeDocument.dataSources}
            registry={activeRegistry}
            mutationHandler={previewEffects.mutationHandler}
            commandHandler={previewEffects.commandHandler}
            downloadHandler={previewEffects.downloadHandler}
            apiAllowlist={previewEffects.apiAllowlist}
            apiMaxResponseBytes={apiMaxResponseBytes}
            apiMaxConcurrentCalls={apiMaxConcurrentCalls}
            onRouteChange={previewEffects.onRouteChange}
          />
        </main>
        <aside className="w-80 flex-shrink-0">
          <div className="flex h-full flex-col">
            <div className="flex border-b border-border">
              <button
                onClick={() => setActiveTab("properties")}
                className={`flex-1 px-4 py-2 text-sm font-medium transition-colors ${
                  activeTab === "properties"
                    ? "border-b-2 border-accent text-accent"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                Properties
              </button>
              <button
                onClick={() => setActiveTab("style")}
                className={`flex-1 px-4 py-2 text-sm font-medium transition-colors ${
                  activeTab === "style"
                    ? "border-b-2 border-accent text-accent"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                Style
              </button>
            </div>
            <div className="flex-1 overflow-hidden">
              {activeTab === "properties" ? (
                <PropertyPanel node={selectedNode} onUpdateNode={editor.handleUpdateNode} />
              ) : (
                <StylePanel node={selectedNode} onUpdateNode={editor.handleUpdateNode} />
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
