export { Editor } from "./Editor";
export type { EditorProps } from "./Editor";
export {
  filterAllowedWidgets,
  isEditorRevisionCurrent,
  isCommandAllowed,
  isSectionAllowed,
  isWidgetAllowed,
} from "./contract";
export type {
  EditorCapabilities,
  EditorDocumentChangeEvent,
  EditorEffectBlockedEvent,
  EditorEffectKind,
  EditorRevision,
  EditorRevisionConflictEvent,
} from "./contract";
export { buildGuardedPreviewEffects } from "./effectGuards";
export type { GuardedPreviewEffects, PreviewEffectGuardOptions } from "./effectGuards";
export {
  BINDING_SCOPE_PREFIXES,
  DEFAULT_MAX_EVENT_DEPTH,
  DEFAULT_MAX_EXPRESSION_DEPTH,
  DEFAULT_MAX_PROPERTY_ENTRIES,
  DEFAULT_REPEAT_MAX_ITEMS,
  DOCUMENT_PROPERTY_DESCRIPTORS,
  NODE_PROPERTY_SCHEMAS,
  NODE_PROPERTY_DESCRIPTORS,
  NODE_PROPERTY_GROUPS,
  RESPONSIVE_BREAKPOINTS,
  STYLE_INTENT_KEYS,
  VISIBILITY_BREAKPOINTS,
  getDocumentPropertyDescriptors,
  getNodePropertyDescriptor,
} from "./propertyDescriptors";
export type {
  DocumentPropertyDescriptor,
  NodePropertyBounds,
  NodePropertyDescriptor,
  NodePropertyGroup,
  NodePropertyKind,
  NodePropertyValue,
} from "./propertyDescriptors";
export { validateNodePropertyPatch } from "./propertyValidation";
export type {
  NodePropertyValidationOptions,
  PropertyValidationError,
  PropertyValidationResult,
} from "./propertyValidation";
