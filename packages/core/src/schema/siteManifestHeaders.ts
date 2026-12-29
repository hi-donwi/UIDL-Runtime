/**
 * Fail-closed Cache-Control, sanitized SEO metadata, and safe JSON-LD helpers
 * for Site/Portal Manifest routes (zero runtime dependencies).
 */

import { containsUnsafeMarkupOrScript, isPrivateRoute, isPublicGuestRoute, isSafeCanonicalUrl } from "./siteManifestConstants";
import type { SiteManifestAudience, SiteManifestRoute, SiteManifestSeo } from "./siteManifest";

export const DEFAULT_PRIVATE_CACHE_CONTROL = "no-store" as const;
export const DEFAULT_PUBLIC_MAX_AGE_SECONDS = 60;
export const DEFAULT_PUBLIC_S_MAX_AGE_SECONDS = 300;
export const DEFAULT_PRIVATE_ROBOTS = "noindex, nofollow" as const;
export const DEFAULT_PUBLIC_ROBOTS = "index, follow" as const;

export type PrivateCacheDirective = "no-store" | "private, no-store";

export interface ResolveRouteCacheControlOptions {
  privateDirective?: PrivateCacheDirective;
  maxAgeSeconds?: number;
  sMaxAgeSeconds?: number;
}

export interface RouteSeoOpenGraph {
  title?: string;
  description?: string;
  url?: string;
  type?: "website" | "article";
}

export interface RouteSeoMetadata {
  title?: string;
  description?: string;
  canonical?: string;
  robots: string;
  og?: RouteSeoOpenGraph;
}

export interface BuildRouteSeoMetadataOptions {
  defaultTitle?: string;
  defaultDescription?: string;
  origin?: string;
  ogType?: "website" | "article";
  defaultPublicRobots?: string;
}

const SAFE_ROBOTS_PATTERN = /^[a-z0-9,:=\- ]+$/i;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function hasRestrictedAudience(audience: SiteManifestAudience): boolean {
  return audience.roles.length > 0 || audience.tiers.length > 0 || audience.permissions.length > 0;
}

function isEffectivePrivateRoute(route: SiteManifestRoute): boolean {
  if (!route || typeof route.path !== "string" || typeof route.kind !== "string" || !route.audience) return true;
  const { actorKinds, roles, tiers, permissions } = route.audience;
  if (![actorKinds, roles, tiers, permissions].every(Array.isArray)) return true;
  return isPrivateRoute(route) || hasRestrictedAudience(route.audience) || route.cache !== "public" || !isPublicGuestRoute(route);
}

function sanitizeText(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || hasControlChar(trimmed) || containsUnsafeMarkupOrScript(trimmed)) return undefined;
  return trimmed;
}

function sanitizeRobots(value: string | undefined, fallback: string): string {
  const cleaned = sanitizeText(value);
  return cleaned && SAFE_ROBOTS_PATTERN.test(cleaned) ? cleaned : fallback;
}

function resolveCanonicalUrl(raw: string | undefined, origin: string | undefined): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || hasControlChar(trimmed) || !isSafeCanonicalUrl(trimmed)) return undefined;
  if (!trimmed.startsWith("/") || typeof origin !== "string") return trimmed;
  const cleanOrigin = origin.trim();
  if (!cleanOrigin || hasControlChar(cleanOrigin) || !isSafeCanonicalUrl(cleanOrigin)) return trimmed;
  try {
    const parsedOrigin = new URL(cleanOrigin);
    if (parsedOrigin.protocol === "https:" || parsedOrigin.protocol === "http:") {
      const combined = `${parsedOrigin.origin}${trimmed}`;
      if (isSafeCanonicalUrl(combined)) return combined;
    }
  } catch {
    return trimmed;
  }
  return trimmed;
}

function firstSectionSeoField(route: SiteManifestRoute, key: keyof SiteManifestSeo): string | undefined {
  if (!Array.isArray(route.sections)) return undefined;
  for (const section of route.sections) {
    const value = section?.seo?.[key];
    if (typeof value === "string") return value;
  }
  return undefined;
}

function buildOpenGraph(
  meta: { title?: string; description?: string; canonical?: string },
  type: "website" | "article",
): RouteSeoOpenGraph | undefined {
  const og: RouteSeoOpenGraph = {};
  if (meta.title) og.title = meta.title;
  if (meta.description) og.description = meta.description;
  if (meta.canonical) og.url = meta.canonical;
  if (Object.keys(og).length === 0) return undefined;
  og.type = type;
  return og;
}

/** Fail-closed `Cache-Control` resolver; private or restricted routes always get `"no-store"`. */
export function resolveRouteCacheControl(route: SiteManifestRoute, options?: ResolveRouteCacheControlOptions): string {
  const privateDirective: PrivateCacheDirective =
    options?.privateDirective === "private, no-store" ? "private, no-store" : DEFAULT_PRIVATE_CACHE_CONTROL;
  if (isEffectivePrivateRoute(route)) return privateDirective;
  const maxAge = options?.maxAgeSeconds ?? DEFAULT_PUBLIC_MAX_AGE_SECONDS;
  const sMaxAge = options?.sMaxAgeSeconds ?? DEFAULT_PUBLIC_S_MAX_AGE_SECONDS;
  if (!Number.isInteger(maxAge) || maxAge < 0 || !Number.isInteger(sMaxAge) || sMaxAge < 0) return privateDirective;
  return `public, max-age=${maxAge}, s-maxage=${sMaxAge}`;
}

/** Builds sanitized SEO metadata; private routes always return `{ robots: "noindex, nofollow" }`. */
export function buildRouteSeoMetadata(route: SiteManifestRoute, options?: BuildRouteSeoMetadataOptions): RouteSeoMetadata {
  if (isEffectivePrivateRoute(route)) return { robots: DEFAULT_PRIVATE_ROBOTS };
  const fallbackRobots = sanitizeRobots(options?.defaultPublicRobots, DEFAULT_PUBLIC_ROBOTS);
  const title = sanitizeText(firstSectionSeoField(route, "title")) ?? sanitizeText(options?.defaultTitle);
  const description = sanitizeText(firstSectionSeoField(route, "description")) ?? sanitizeText(options?.defaultDescription);
  const canonical = resolveCanonicalUrl(firstSectionSeoField(route, "canonical"), options?.origin);
  const robots = sanitizeRobots(firstSectionSeoField(route, "robots"), fallbackRobots);
  const og = buildOpenGraph({ title, description, canonical }, options?.ogType ?? "website");
  const result: RouteSeoMetadata = { robots };
  if (title) result.title = title;
  if (description) result.description = description;
  if (canonical) result.canonical = canonical;
  if (og) result.og = og;
  return result;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function assertJsonValue(value: unknown, seen: WeakSet<object>, inArray: boolean): void {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("JSON-LD data cannot contain non-finite numbers");
    return;
  }
  if (typeof value === "undefined") {
    if (inArray) throw new TypeError("JSON-LD arrays cannot contain undefined values");
    return;
  }
  if (typeof value !== "object") throw new TypeError(`JSON-LD data cannot contain ${typeof value} values`);
  if (seen.has(value)) throw new TypeError("JSON-LD data cannot contain circular references");
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item) => assertJsonValue(item, seen, true));
  } else if (isPlainObject(value)) {
    Object.values(value).forEach((entry) => assertJsonValue(entry, seen, false));
  } else {
    throw new TypeError("JSON-LD data must contain only plain objects, arrays, and JSON primitives");
  }
  seen.delete(value);
}

/** Validates a plain JSON-serializable object and escapes script-tag breakout sequences. */
export function serializeSafeJsonLd(data: Record<string, unknown>): string {
  if (!isPlainObject(data)) throw new TypeError("JSON-LD data must be a plain object");
  assertJsonValue(data, new WeakSet<object>(), false);
  const escaped = JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  if (/<\s*\/?\s*script/i.test(escaped)) {
    throw new TypeError("Unsafe script breakout sequence detected in JSON-LD output");
  }
  return escaped;
}
