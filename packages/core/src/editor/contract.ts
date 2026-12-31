import type { ComponentRegistry, UIDLDocument, WidgetManifest } from "../types";

/** Host-owned optimistic concurrency token paired with a controlled document. */
export type EditorRevision = string | number;

/** Returns true only when a defined editor base revision still matches the host revision. */
export function isEditorRevisionCurrent(
  baseRevision: EditorRevision | undefined,
  currentRevision: EditorRevision | undefined,
): boolean {
  return baseRevision !== undefined && currentRevision !== undefined && Object.is(baseRevision, currentRevision);
}

/** Payload emitted when a controlled editor produces a document change. */
export interface EditorDocumentChangeEvent {
  document: UIDLDocument;
  baseRevision: EditorRevision | undefined;
}

/** Payload emitted when an external revision supersedes an in-flight local edit. */
export interface EditorRevisionConflictEvent {
  expectedRevision: EditorRevision;
  currentRevision: EditorRevision | undefined;
  document: UIDLDocument;
}

/** Outbound or runtime side-effect categories blocked in authoring preview mode. */
export type EditorEffectKind =
  | "mutate"
  | "command"
  | "api"
  | "download"
  | "navigate"
  | "save"
  | "load";

/** Diagnostic event emitted whenever an effect is blocked by policy or preview mode. */
export interface EditorEffectBlockedEvent {
  effect: EditorEffectKind;
  reason: string;
  detail?: string;
  payload?: unknown;
}

/** Host-supplied allowlist controlling permitted authoring widgets, sections, and commands. */
export interface EditorCapabilities {
  /** Allowlist of widget types permitted in the palette and editor node operations. */
  widgets?: readonly string[];
  /** Allowlist of section types permitted during authoring checks. */
  sections?: readonly string[];
  /** Allowlist of host command names permitted in preview `command` actions. */
  commands?: readonly string[];
}

/**
 * Returns true only when `widgetType` is registered in `registry` and, when
 * `capabilities.widgets` is provided, explicitly allowlisted (fail-closed).
 */
export function isWidgetAllowed(
  widgetType: string,
  registry: ComponentRegistry,
  capabilities?: EditorCapabilities,
): boolean {
  if (!registry.has(widgetType)) return false;
  if (!capabilities?.widgets) return true;
  return capabilities.widgets.includes(widgetType);
}

/**
 * Lists palette-visible widgets filtered by both the active registry and any
 * host capability allowlist.
 */
export function filterAllowedWidgets(
  registry: ComponentRegistry,
  capabilities?: EditorCapabilities,
): WidgetManifest[] {
  return registry
    .list()
    .filter((widget) => !widget.hideFromPalette && isWidgetAllowed(widget.type, registry, capabilities));
}

/**
 * Returns true when `commandName` is permitted by `capabilities.commands`.
 * When no command allowlist is supplied, handler presence remains the gate.
 */
export function isCommandAllowed(
  commandName: string,
  capabilities?: EditorCapabilities,
): boolean {
  if (!capabilities?.commands) return true;
  return capabilities.commands.includes(commandName);
}

/**
 * Returns true when `sectionType` is permitted by `capabilities.sections`.
 * When no section allowlist is supplied, all registered sections are allowed.
 */
export function isSectionAllowed(
  sectionType: string,
  capabilities?: EditorCapabilities,
): boolean {
  if (!capabilities?.sections) return true;
  return capabilities.sections.includes(sectionType);
}
