import * as z from "zod";
import type { UIDLDefinition, UIDLNode, DesignTokens } from "../types";
import { ThemePresetSchema } from "./theme";

export const ResponsiveValueSchema = z.record(z.string(), z.unknown());

/** Property-level binding reference; path scope and secret checks remain semantic validation. */
export const BindingReferenceSchema = z.union([
  z.string(),
  z.object({ $bind: z.string() }).strict(),
]);

export const BindingMapSchema = z.record(z.string(), BindingReferenceSchema);

export const VisibilitySchema = z.object({
  condition: z.unknown().optional(),
  breakpoints: z.array(z.enum(["mobile", "tablet", "desktop", "wide"])).optional(),
});

export const RepeatSchema = z.object({
  // The rows, the name of a data source, or the parameter of a component that holds either.
  dataSource: z.union([z.array(z.unknown()), z.string(), z.object({ $bind: z.string().startsWith("param.") }).strict()]).optional(),
  itemName: z.string().optional(),
  useIndex: z.boolean().optional(),
});

const nodeShape = {
  id: z.string(),
  type: z.string(),
  name: z.string().optional(),
  props: z.record(z.string(), z.unknown()).optional(),
  style: z.record(z.string(), z.unknown()).optional(),
  children: z.array(z.lazy(() => NodeSchema)).optional(),
  slots: z.record(z.string(), z.array(z.lazy(() => NodeSchema))).optional(),
  responsive: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("DEPRECATED: responsive overrides are migrating into style values. This field is preserved for backward compatibility only."),
  visibility: VisibilitySchema.optional(),
  bindings: z.record(z.string(), z.unknown()).optional(),
  events: z.record(z.string(), z.unknown()).optional(),
  repeat: RepeatSchema.optional(),
  ref: z.string().optional(),
  componentId: z.string().optional(),
  args: z.record(z.string(), z.unknown()).optional(),
  themeRef: z.string().optional(),
  testId: z.string().optional(),
};

export const NodeSchema: z.ZodType<UIDLNode> = z.object(nodeShape);

export const ComponentParamSchema = z.object({
  type: z.enum(["string", "number", "boolean", "array", "object", "action"]),
  description: z.string().optional(),
  enum: z.array(z.string()).min(1).optional(),
  default: z.unknown().optional(),
  required: z.boolean().optional(),
}).strict();

export const ComponentPatchSchema = z.object({
  props: z.record(z.string(), z.unknown()).optional(),
  style: z.record(z.string(), z.unknown()).optional(),
  args: z.record(z.string(), z.unknown()).optional(),
  visibility: VisibilitySchema.optional(),
  themeRef: z.string().optional(),
}).strict();

export const DefinitionSchema: z.ZodType<UIDLDefinition> = z.object({
  ...nodeShape,
  description: z.string().optional(),
  params: z.record(z.string(), ComponentParamSchema).optional(),
  variants: z.record(z.string(), z.record(z.string(), z.record(z.string(), ComponentPatchSchema))).optional(),
});

export const ThemePresetsSchema = z.array(ThemePresetSchema);

export const LayoutConfigSchema = z.object({
  container: z.enum(["full", "constrained", "narrow", "prose"]).optional(),
  maxWidth: z.string().optional(),
  padding: z.union([z.enum(["none", "compact", "standard", "responsive", "spacious"]), z.string()]).optional(),
  centered: z.boolean().optional(),
});

export const PresentationPresetReferenceSchema = z.object({
  id: z.string().min(1),
  version: z.string().min(1),
}).strict();

export const DocumentSchema = z.object({
  $schema: z.string().optional(),
  version: z.string(),
  id: z.string(),
  name: z.string(),
  route: z.string().optional(),
  theme: z.string().optional(),
  presentationPreset: PresentationPresetReferenceSchema.optional(),
  layout: LayoutConfigSchema.optional(),
  state: z.record(z.string(), z.unknown()).optional(),
  // Each entry is either an inline array (resolved synchronously, as it always has been) or a
  // `{ "$query": { collection, filters, sort, page, search, fields } }` descriptor resolved
  // asynchronously against a DataAdapter by <UIDocumentRenderer />'s effect loop — see
  // state/dataSources.ts and .notes/plan/01-arsitektur-target.md §3. Left as z.unknown() rather
  // than a discriminated union so documents authored before this existed keep validating
  // unchanged; state/dataSources.ts's isQueryDataSource() is the actual runtime discriminator.
  dataSources: z.record(z.string(), z.unknown()).optional(),
  definitions: z.record(z.string(), DefinitionSchema).optional(),
  root: NodeSchema,
});

export const DesignTokensSchema: z.ZodType<DesignTokens> = z.object({
  color: z.record(z.string(), z.string()).optional(),
  font: z.record(z.string(), z.string()).optional(),
  spacing: z.record(z.string(), z.string()).optional(),
  radius: z.record(z.string(), z.string()).optional(),
  shadow: z.record(z.string(), z.unknown()).optional(),
});

export type DocumentInput = z.input<typeof DocumentSchema>;
export type NodeInput = z.input<typeof NodeSchema>;
export type ThemePresetsInput = z.input<typeof ThemePresetsSchema>;
