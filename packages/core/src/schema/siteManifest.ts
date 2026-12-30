import * as z from "zod";
import {
  SITE_CACHE_MODES,
  SITE_MANIFEST_VERSION,
  SITE_ROUTE_KINDS,
  isSiteManifestIssueCode,
  type SiteManifestIssueCode,
  type SiteManifestValidationIssue,
  type SiteManifestValidationOptions,
} from "./siteManifestConstants";
import {
  SiteManifestAudienceSchema,
  SiteManifestLocalizedLabelSchema,
  SiteManifestNavGroupSchema,
  SiteManifestNavItemSchema,
  SiteManifestViewContextSchema,
  type SiteManifestAudience,
  type SiteManifestLocalizedLabel,
  type SiteManifestNavGroup,
  type SiteManifestNavItem,
  type SiteManifestViewContext,
} from "./siteManifestMultiPage";
import { collectSiteManifestFindings } from "./siteManifestRules";

export {
  PRIVATE_ROUTE_KINDS,
  SITE_CACHE_MODES,
  SITE_MANIFEST_ISSUE_CODES,
  SITE_MANIFEST_VERSION,
  SITE_ROUTE_KINDS,
  SITE_SECTION_TYPES,
  SITE_SURFACES,
  containsUnsafeMarkupOrScript,
  isPrivateRoute,
  isPublicGuestRoute,
  isSafeCanonicalUrl,
  isSafeRoutePath,
  normalizeRoutePath,
  type SiteCacheMode,
  type SiteManifestAuthorizedBindings,
  type SiteManifestBindingAllowlist,
  type SiteManifestIssueCode,
  type SiteManifestValidationIssue,
  type SiteManifestValidationOptions,
  type SiteRouteKind,
  type SiteSectionType,
  type SiteSurface,
} from "./siteManifestConstants";
export {
  SiteManifestAudienceSchema,
  SiteManifestLocalizedLabelSchema,
  SiteManifestNavGroupSchema,
  SiteManifestNavItemSchema,
  SiteManifestViewContextSchema,
  type SiteManifestAudience,
  type SiteManifestLocalizedLabel,
  type SiteManifestNavGroup,
  type SiteManifestNavItem,
  type SiteManifestViewContext,
};
export { detectRouteCollisions, type RouteCollisionFinding } from "./siteManifestRouteCollision";

export const SiteManifestBindingSchema = z
  .object({
    view: z.string().min(1).optional(),
    query: z.string().min(1).optional(),
    columns: z.array(z.string().min(1)).optional(),
  })
  .strict();

export const SiteManifestSeoSchema = z
  .object({
    title: z.string().min(1).optional(),
    description: z.string().optional(),
    canonical: z.string().min(1).optional(),
    robots: z.string().min(1).optional(),
  })
  .strict();

export const SiteManifestSectionSchema = z
  .object({
    type: z.string().min(1),
    binding: SiteManifestBindingSchema.optional(),
    visibility: z.string().min(1).optional(),
    seo: SiteManifestSeoSchema.optional(),
  })
  .strict();

export const SiteManifestRouteSchema = z
  .object({
    path: z.string().min(1),
    kind: z.enum(SITE_ROUTE_KINDS),
    audience: SiteManifestAudienceSchema,
    layout: z.string().min(1),
    viewContext: SiteManifestViewContextSchema.optional(),
    sections: z.array(SiteManifestSectionSchema),
    cache: z.enum(SITE_CACHE_MODES),
  })
  .strict();

export const SiteManifestHostCapabilitiesSchema = z
  .object({
    commands: z.array(z.string().min(1)),
  })
  .strict();

export const SiteManifestEditorSchema = z
  .object({
    nodeSchemaVersion: z.string().min(1),
    controlledDocument: z.boolean(),
    externalRevision: z.boolean(),
  })
  .strict();

const BaseSiteManifestSchema = z
  .object({
    manifestVersion: z.literal(SITE_MANIFEST_VERSION),
    siteId: z.string().min(1),
    workspaceId: z.string().min(1),
    generation: z.number().int().min(1),
    defaultLocale: z.string().min(1),
    routes: z.array(SiteManifestRouteSchema),
    navigation: z.array(SiteManifestNavGroupSchema).optional(),
    hostCapabilities: SiteManifestHostCapabilitiesSchema,
    editor: SiteManifestEditorSchema,
  })
  .strict();

/** Builds a strict Zod schema for `SiteManifest` with optional host policy allowlists. */
export function createSiteManifestSchema(options?: SiteManifestValidationOptions) {
  return BaseSiteManifestSchema.superRefine((manifest, ctx) => {
    const findings = collectSiteManifestFindings(manifest, options);
    for (const finding of findings) {
      ctx.addIssue({
        code: "custom",
        path: finding.pathSegments,
        message: finding.message,
        params: { siteManifestCode: finding.code },
      });
    }
  });
}

/** Default strict schema enforcing version `1.0` and all built-in safety rules. */
export const SiteManifestSchema = createSiteManifestSchema();

export type SiteManifestBinding = z.infer<typeof SiteManifestBindingSchema>;
export type SiteManifestSeo = z.infer<typeof SiteManifestSeoSchema>;
export type SiteManifestSection = z.infer<typeof SiteManifestSectionSchema>;
export type SiteManifestRoute = z.infer<typeof SiteManifestRouteSchema>;
export type SiteManifestHostCapabilities = z.infer<typeof SiteManifestHostCapabilitiesSchema>;
export type SiteManifestEditor = z.infer<typeof SiteManifestEditorSchema>;
export type SiteManifest = z.infer<typeof BaseSiteManifestSchema>;

export type SiteManifestValidationResult =
  | { ok: true; manifest: SiteManifest; issues: [] }
  | { ok: false; issues: SiteManifestValidationIssue[] };

function formatIssuePath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((acc, segment) => {
    if (typeof segment === "number") return `${acc}[${segment}]`;
    const key = String(segment);
    return acc ? `${acc}.${key}` : key;
  }, "");
}

function resolveIssueCode(issue: z.core.$ZodIssue): SiteManifestIssueCode {
  if (issue.code === "custom" && issue.params && isSiteManifestIssueCode(issue.params.siteManifestCode)) {
    return issue.params.siteManifestCode;
  }
  if (issue.path.length === 1 && issue.path[0] === "manifestVersion") {
    return "unsupported_manifest_version";
  }
  return "schema_error";
}

/**
 * Validates an untrusted value against the versioned Site/Portal Manifest
 * contract and fails closed on unknown versions, unsafe paths/markup,
 * route collisions, dangling/unsafe navigation, unauthorized bindings,
 * private routes marked public, or unregistered sections/commands.
 */
export function validateSiteManifest(
  input: unknown,
  options?: SiteManifestValidationOptions,
): SiteManifestValidationResult {
  const schema = options ? createSiteManifestSchema(options) : SiteManifestSchema;
  const parsed = schema.safeParse(input);
  if (parsed.success) {
    return { ok: true, manifest: parsed.data, issues: [] };
  }
  const issues: SiteManifestValidationIssue[] = parsed.error.issues.map((issue) => ({
    code: resolveIssueCode(issue),
    path: formatIssuePath(issue.path),
    message: issue.message,
  }));
  return { ok: false, issues };
}
