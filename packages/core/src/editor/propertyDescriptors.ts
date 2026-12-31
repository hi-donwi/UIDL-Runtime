import type { UIDLDocument } from "../types";
import type { BreakpointId } from "../types/editor";
import { ActionSchema, ActionsSchema } from "../schemas/actions";
import { BindingMapSchema, RepeatSchema, VisibilitySchema } from "../schemas/document";
import { StyleIntentSchema } from "../schemas/theme";
import type { EditorCapabilities } from "./contract";
import * as z from "zod";

/** Contract property groups exposed to host authoring studios for a UIDL node. */
export const NODE_PROPERTY_GROUPS = [
  "style",
  "responsive",
  "visibility",
  "bindings",
  "events",
  "repeat",
] as const;

export type NodePropertyGroup = (typeof NODE_PROPERTY_GROUPS)[number];
export type NodePropertyKind = "object" | "map" | "expression" | "binding" | "action" | "loop";

/** Canonical responsive breakpoints shared with the editor and theme presets. */
export const RESPONSIVE_BREAKPOINTS = ["base", "sm", "md", "lg", "xl", "2xl"] as const satisfies readonly BreakpointId[];

/** Viewport breakpoint names accepted inside `visibility.breakpoints`. */
export const VISIBILITY_BREAKPOINTS = ["mobile", "tablet", "desktop", "wide"] as const;

/** Allowed scope prefixes for node data bindings and component parameter bindings. */
export const BINDING_SCOPE_PREFIXES = ["local", "state", "session", "route", "data", "param"] as const;

/** Typed `StyleIntent` keys permitted inside node `style` and responsive style maps. */
export const STYLE_INTENT_KEYS = [
  "gap", "padding", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "margin", "marginTop", "marginRight", "marginBottom", "marginLeft",
  "width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight",
  "flexDirection", "justifyContent", "alignItems", "display", "position",
  "inset", "top", "right", "bottom", "left", "zIndex",
  "background", "color", "fontSize", "fontWeight", "lineHeight", "letterSpacing",
  "borderRadius", "borderWidth", "borderColor", "shadow", "opacity", "typography",
] as const;

export const DEFAULT_REPEAT_MAX_ITEMS = 500;
export const DEFAULT_MAX_PROPERTY_ENTRIES = 64;
export const DEFAULT_MAX_EXPRESSION_DEPTH = 8;
export const DEFAULT_MAX_EVENT_DEPTH = 6;

/** Zod schemas backing the public editor property groups. */
export const NODE_PROPERTY_SCHEMAS = {
  style: StyleIntentSchema.strict(),
  responsive: z.partialRecord(z.enum(RESPONSIVE_BREAKPOINTS), z.union([
    z.string(),
    z.number().finite(),
    StyleIntentSchema.strict(),
  ])).refine(
    (value) => Object.keys(value).length > 0,
    { message: "Responsive properties must include at least one breakpoint." },
  ),
  visibility: VisibilitySchema.strict(),
  bindings: BindingMapSchema,
  events: z.record(z.string(), z.union([ActionSchema, ActionsSchema])),
  repeat: RepeatSchema.extend({
    maxItems: z.number().int().min(1).max(DEFAULT_REPEAT_MAX_ITEMS).optional(),
  }).strict(),
} as const satisfies Record<NodePropertyGroup, z.ZodType>;

export type NodePropertyValue<K extends NodePropertyGroup> = z.infer<(typeof NODE_PROPERTY_SCHEMAS)[K]>;

export interface NodePropertyBounds {
  readonly min?: number;
  readonly max?: number;
  readonly maxEntries?: number;
  readonly maxDepth?: number;
}

/** Pure, serializable descriptor for one editable UIDL node property group. */
export interface NodePropertyDescriptor {
  readonly key: NodePropertyGroup;
  readonly group: NodePropertyGroup;
  readonly label: string;
  readonly description: string;
  readonly kind: NodePropertyKind;
  readonly allowedKeys?: readonly string[];
  readonly breakpoints?: readonly BreakpointId[];
  readonly scopePrefixes?: readonly string[];
  readonly bounds?: NodePropertyBounds;
  readonly requiresCapability?: keyof EditorCapabilities;
  readonly securityNote: string;
}

/** Pure, serializable descriptor for one editable UIDL document metadata field. */
export interface DocumentPropertyDescriptor {
  readonly key: keyof Omit<UIDLDocument, "$schema" | "version" | "id" | "root">;
  readonly label: string;
  readonly description: string;
  readonly kind: "string" | "object" | "map";
  readonly required?: boolean;
}

export const NODE_PROPERTY_DESCRIPTORS: readonly NodePropertyDescriptor[] = [
  {
    key: "style",
    group: "style",
    label: "Style",
    description: "Typed StyleIntent tokens and safe scalar or responsive values.",
    kind: "object",
    allowedKeys: STYLE_INTENT_KEYS,
    breakpoints: RESPONSIVE_BREAKPOINTS,
    bounds: { maxEntries: DEFAULT_MAX_PROPERTY_ENTRIES },
    securityNote: "Rejects unknown style keys and raw CSS injection constructs.",
  },
  {
    key: "responsive",
    group: "responsive",
    label: "Responsive",
    description: "Breakpoint-keyed overrides using canonical viewport keys.",
    kind: "map",
    breakpoints: RESPONSIVE_BREAKPOINTS,
    allowedKeys: STYLE_INTENT_KEYS,
    bounds: { maxEntries: RESPONSIVE_BREAKPOINTS.length },
    securityNote: "Accepts only canonical breakpoint keys and non-null safe values.",
  },
  {
    key: "visibility",
    group: "visibility",
    label: "Visibility",
    description: "Declarative condition AST or binding path with optional viewport breakpoints.",
    kind: "expression",
    allowedKeys: ["condition", "breakpoints"],
    bounds: { maxDepth: DEFAULT_MAX_EXPRESSION_DEPTH },
    securityNote: "Rejects executable JavaScript, eval, script tags, and prototype keys.",
  },
  {
    key: "bindings",
    group: "bindings",
    label: "Bindings",
    description: "Map of node props to scoped binding references.",
    kind: "binding",
    scopePrefixes: BINDING_SCOPE_PREFIXES,
    bounds: { maxEntries: DEFAULT_MAX_PROPERTY_ENTRIES },
    securityNote: "Rejects unknown scopes, reserved prototype keys, and secret-like paths.",
  },
  {
    key: "events",
    group: "events",
    label: "Events",
    description: "Declarative action definitions keyed by event name.",
    kind: "action",
    bounds: { maxEntries: DEFAULT_MAX_PROPERTY_ENTRIES, maxDepth: DEFAULT_MAX_EVENT_DEPTH },
    requiresCapability: "commands",
    securityNote: "Enforces capabilities.commands allowlist fail-closed when supplied.",
  },
  {
    key: "repeat",
    group: "repeat",
    label: "Repeat",
    description: "Bounded collection loop configuration with optional item alias and index flag.",
    kind: "loop",
    allowedKeys: ["dataSource", "itemName", "useIndex", "maxItems"],
    bounds: { min: 1, max: DEFAULT_REPEAT_MAX_ITEMS },
    securityNote: "Requires a valid non-secret source, safe alias, and bounded maxItems.",
  },
] as const;

export const DOCUMENT_PROPERTY_DESCRIPTORS: readonly DocumentPropertyDescriptor[] = [
  { key: "name", label: "Name", description: "Human-readable document title.", kind: "string", required: true },
  { key: "route", label: "Route", description: "Target route pattern for the document.", kind: "string" },
  { key: "theme", label: "Theme", description: "Theme preset identifier applied at render time.", kind: "string" },
  { key: "presentationPreset", label: "Presentation Preset", description: "Version-pinned presentation preset reference.", kind: "object" },
  { key: "layout", label: "Layout", description: "Container width, maxWidth, padding, and centering settings.", kind: "object" },
  { key: "state", label: "State", description: "Initial document-scoped reactive state map.", kind: "map" },
  { key: "dataSources", label: "Data Sources", description: "Inline arrays or declarative query descriptors.", kind: "map" },
  { key: "definitions", label: "Definitions", description: "Reusable named component definitions.", kind: "map" },
] as const;

const DESCRIPTOR_BY_KEY = new Map<string, NodePropertyDescriptor>(
  NODE_PROPERTY_DESCRIPTORS.map((descriptor) => [descriptor.key, descriptor]),
);

/** Returns the descriptor for a node property key, or `undefined` if unknown. */
export function getNodePropertyDescriptor(key: string): NodePropertyDescriptor | undefined {
  return DESCRIPTOR_BY_KEY.get(key);
}

/** Returns the immutable list of editable document-level property descriptors. */
export function getDocumentPropertyDescriptors(): readonly DocumentPropertyDescriptor[] {
  return DOCUMENT_PROPERTY_DESCRIPTORS;
}
