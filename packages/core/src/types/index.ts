export interface LayoutConfig {
  /** High-level container width constraint */
  container?: "full" | "constrained" | "narrow" | "prose";
  /** Explicit max-width value, e.g. "80rem", "1280px", "100%" */
  maxWidth?: string;
  /** Responsive padding mode or explicit padding */
  padding?: "none" | "compact" | "standard" | "responsive" | "spacious" | string;
  /** Center the container horizontally with margin auto */
  centered?: boolean;
}

/** A version-pinned reference to a presentation preset owned by the runtime catalog. */
export interface PresentationPresetReference {
  id: string;
  version: string;
}

export interface UIDLDocument {
  $schema?: string;
  version: string;
  id: string;
  name: string;
  route?: string;
  theme?: string;
  presentationPreset?: PresentationPresetReference;
  layout?: LayoutConfig;
  state?: Record<string, unknown>;
  dataSources?: Record<string, unknown>;
  /**
   * Named, reusable node sub-trees ("component templates"). A node with `componentId: "X"`
   * instantiates `definitions.X` at render time — see `renderer/instantiateComponent.ts`.
   */
  definitions?: Record<string, UIDLDefinition>;
  root: UIDLNode;
}

/** What a parameter of a component holds. `action` is one or more actions, for `events`. */
export type ComponentParamType = "string" | "number" | "boolean" | "array" | "object" | "action";

/** A parameter of a component. The content of the definition reads it as `param.<name>`. */
export interface ComponentParam {
  type: ComponentParamType;
  description?: string;
  /** The values a `string` parameter may have. */
  enum?: string[];
  /** What the parameter holds when an instance gives nothing for it. It is taken as it is written. */
  default?: unknown;
  /** Set when an instance must give the argument. */
  required?: boolean;
}

/** What a choice of a variant changes on one node of the definition. */
export interface ComponentPatch {
  props?: Record<string, unknown>;
  style?: Record<string, unknown>;
  args?: Record<string, unknown>;
  visibility?: Record<string, unknown>;
  themeRef?: string;
}

/** The root node of a component, with what the component takes (ADR-0029). */
export interface UIDLDefinition extends UIDLNode {
  description?: string;
  params?: Record<string, ComponentParam>;
  /**
   * What a parameter changes besides the values that read it: for each choice of a parameter with
   * an `enum`, or `"true"` and `"false"` of a `boolean`, the changes by the id of a node.
   */
  variants?: Record<string, Record<string, Record<string, ComponentPatch>>>;
}

export interface UIDLNode {
  id: string;
  type: string;
  name?: string;
  props?: Record<string, unknown>;
  style?: Record<string, unknown>;
  children?: UIDLNode[];
  slots?: Record<string, UIDLNode[]>;
  responsive?: Record<string, unknown>;
  visibility?: Record<string, unknown>;
  bindings?: Record<string, unknown>;
  events?: Record<string, unknown>;
  repeat?: Record<string, unknown>;
  ref?: string;
  componentId?: string;
  /** What an instance gives for the parameters of the component that `componentId` names. */
  args?: Record<string, unknown>;
  themeRef?: string;
  testId?: string;
}

export interface DesignTokens {
  color?: Record<string, string>;
  font?: Record<string, string>;
  spacing?: Record<string, string>;
  radius?: Record<string, string>;
  shadow?: Record<string, unknown>;
}

export interface WidgetManifest<TProps = Record<string, unknown>> {
  type: string;
  component: React.ComponentType<TProps>;
  category: "layout" | "base" | "form" | "data" | "navigation" | "advanced";
  acceptsChildren: boolean;
  defaultProps?: Partial<TProps>;
  propDescriptors?: ComponentPropDescriptor[];
  propSchema?: Record<string, unknown>;
  slots?: string[];
  events?: string[];
  eventDescriptors?: ComponentEventDescriptor[];
  /**
   * Hide from the Editor's WidgetPalette (Round 15). Chrome widgets like Sidebar/Navbar/
   * Toolbar/Drawer/Panel are part of the document vocabulary and still fully renderable
   * from JSON — they just aren't meant to be drag-dropped into a canvas by authors.
   * Absent = visible, same as before this flag existed.
   */
  hideFromPalette?: boolean;
  /** Native runtime parity and safe fallback declarations for Android, Flutter, and other targets. */
  parity?: WidgetParityMetadata;
  toTailwind?: (props: TProps, style?: Record<string, unknown>) => string;
}

export type WidgetFallbackKind = "list" | "text" | "unavailable";

export interface RuntimeParityDescriptor {
  supported: boolean;
  fallback: WidgetFallbackKind;
  notes?: string;
}

export interface WidgetParityMetadata {
  android: RuntimeParityDescriptor;
  flutter: RuntimeParityDescriptor;
  rust?: RuntimeParityDescriptor;
}

export type ComponentPropType = "string" | "number" | "boolean" | "enum" | "array" | "object" | "node";

export interface ComponentPropDescriptor {
  name: string;
  type: ComponentPropType;
  description?: string;
  values?: readonly string[];
  required?: boolean;
  bindable?: boolean;
}

export interface ComponentEventDescriptor {
  name: string;
  description?: string;
  payload?: "value" | "rowAction" | "card" | "node" | "submit" | "close" | "event";
}

export interface ComponentRegistry {
  get(type: string): WidgetManifest | undefined;
  register(manifest: WidgetManifest): void;
  has(type: string): boolean;
  list(): WidgetManifest[];
}

export type {
  Theme,
  ThemePreset,
  PrimitiveTokens,
  SemanticTokens,
  TypographyToken,
  ComponentVariant,
  StyleIntent,
  ResponsiveValue,
} from "./theme";
