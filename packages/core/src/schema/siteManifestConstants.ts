/**
 * Constants, types, and pure safety predicates for versioned Site/Portal
 * Manifest documents (zero runtime dependencies).
 */

export const SITE_MANIFEST_VERSION = "1.0" as const;

export const SITE_ROUTE_KINDS = ["page", "auth", "portal", "form", "detail"] as const;
export type SiteRouteKind = (typeof SITE_ROUTE_KINDS)[number];

export const SITE_SURFACES = ["public", "portal", "auth"] as const;
export type SiteSurface = (typeof SITE_SURFACES)[number];

export const PRIVATE_ROUTE_KINDS = ["auth", "portal", "form"] as const;

export const SITE_SECTION_TYPES = [
  "hero",
  "features",
  "pricing",
  "cms",
  "list",
  "detail",
  "form",
  "wizard",
  "dashboard",
  "custom",
] as const;
export type SiteSectionType = (typeof SITE_SECTION_TYPES)[number];

export const SITE_CACHE_MODES = ["public", "no-store"] as const;
export type SiteCacheMode = (typeof SITE_CACHE_MODES)[number];

export const SITE_MANIFEST_ISSUE_CODES = [
  "schema_error",
  "unsupported_manifest_version",
  "duplicate_route_path",
  "route_pattern_collision",
  "unsafe_route_path",
  "unregistered_section_type",
  "unregistered_command",
  "private_route_public_cache",
  "invalid_view_context_surface",
  "dangling_navigation_link",
  "unsafe_navigation_url",
  "duplicate_navigation_id",
  "unauthorized_binding",
  "unsafe_markup_or_script",
  "unsafe_canonical_url",
  "private_column_exposed",
  "invalid_json_ld",
] as const;
export type SiteManifestIssueCode = (typeof SITE_MANIFEST_ISSUE_CODES)[number];

export interface SiteManifestValidationIssue {
  code: SiteManifestIssueCode;
  path: string;
  message: string;
}

/** Per-audience allowlist for Kerangka view, query, and column bindings. */
export interface SiteManifestBindingAllowlist {
  /** Authorized Kerangka view names for this audience. */
  views?: readonly string[];
  /** Authorized Kerangka query names for this audience. */
  queries?: readonly string[];
  /** Optional allowed columns keyed by Kerangka view name. */
  columns?: Readonly<Record<string, readonly string[]>>;
  /** Optional private columns explicitly forbidden for this audience. */
  privateColumns?: readonly string[];
}

/** Map of actorKind (or `"*"` fallback) to its authorized Kerangka binding allowlist. */
export interface SiteManifestAuthorizedBindings {
  byAudience: Readonly<Record<string, SiteManifestBindingAllowlist>>;
}

export interface SiteManifestValidationOptions {
  /** Override allowed `section.type` values. Defaults to `SITE_SECTION_TYPES`. */
  allowedSectionTypes?: readonly string[];
  /** Optional allowlist for `hostCapabilities.commands`. When provided, unknown commands fail. */
  allowedCommands?: readonly string[];
  /** Optional list of private column names forbidden in public guest route bindings. */
  privateColumns?: readonly string[];
  /** Optional caller-supplied Kerangka view/query/column allowlist per audience. */
  authorizedBindings?: SiteManifestAuthorizedBindings;
}

const UNSAFE_MARKUP_PATTERNS: readonly RegExp[] = [
  /<\s*script\b/i,
  /<\/?[a-z][a-z0-9-]*(?:\s|\/|>|$)/i,
  /<!--/,
  /\b(?:javascript|vbscript)\s*:/i,
  /\bdata\s*:\s*(?:text\/html|application\/xhtml\+xml|image\/svg\+xml)/i,
  /\bon(?:load|error|click|dblclick|mouseover|mouseout|mouseenter|mouseleave|focus|blur|input|change|submit|keydown|keyup|pointerdown)\s*=/i,
];

const UNSAFE_PATH_CHARS = /[\s<>"'`\\]/;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

const UNSAFE_SCHEME_PATTERN = /(?:^|\/)(?:javascript|vbscript|data|http|https|file):/i;
const ISSUE_CODE_SET: ReadonlySet<string> = new Set(SITE_MANIFEST_ISSUE_CODES);
const PRIVATE_KIND_SET: ReadonlySet<string> = new Set(PRIVATE_ROUTE_KINDS);

export function isSiteManifestIssueCode(value: unknown): value is SiteManifestIssueCode {
  return typeof value === "string" && ISSUE_CODE_SET.has(value);
}

/** Rejects raw HTML tags, script tags, dangerous URL schemes, and inline event handlers. */
export function containsUnsafeMarkupOrScript(value: string): boolean {
  return UNSAFE_MARKUP_PATTERNS.some((pattern) => pattern.test(value));
}

/** Normalizes trailing slashes (preserving root `/`) for duplicate route detection. */
export function normalizeRoutePath(path: string): string {
  if (path.length > 1 && path.endsWith("/")) {
    return path.replace(/\/+$/, "") || "/";
  }
  return path;
}

/** Validates a relative route path while permitting route params such as `/products/:slug`. */
export function isSafeRoutePath(path: string): boolean {
  if (!path.startsWith("/") || path.includes("//") || path.includes("..")) {
    return false;
  }
  if (hasControlChar(path) || UNSAFE_PATH_CHARS.test(path) || UNSAFE_SCHEME_PATTERN.test(path)) {
    return false;
  }
  return !containsUnsafeMarkupOrScript(path);
}

/** Accepts either a safe site-relative path or an http(s) URL without credentials. */
export function isSafeCanonicalUrl(value: string): boolean {
  if (containsUnsafeMarkupOrScript(value)) {
    return false;
  }
  if (value.startsWith("/")) {
    return isSafeRoutePath(value);
  }
  try {
    const parsed = new URL(value);
    const hasValidProtocol = parsed.protocol === "https:" || parsed.protocol === "http:";
    return hasValidProtocol && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/** Returns true for non-static or private route kinds, `/portal/*` paths, or auth/portal surfaces. */
export function isPrivateRoute(route: {
  path: string;
  kind: SiteRouteKind;
  viewContext?: { surface: SiteSurface };
}): boolean {
  const normalized = normalizeRoutePath(route.path);
  const surface = route.viewContext?.surface;
  return (
    PRIVATE_KIND_SET.has(route.kind) ||
    normalized === "/portal" ||
    normalized.startsWith("/portal/") ||
    surface === "auth" ||
    surface === "portal"
  );
}

/** Returns true only when a route is explicitly public, cacheable, and open to guest/anonymous actors. */
export function isPublicGuestRoute(route: {
  path: string;
  kind: SiteRouteKind;
  cache: SiteCacheMode;
  audience: { actorKinds: readonly string[] };
  viewContext?: { surface: SiteSurface };
}): boolean {
  if (isPrivateRoute(route) || route.cache !== "public") {
    return false;
  }
  return route.audience.actorKinds.includes("guest") || route.audience.actorKinds.includes("anonymous");
}
