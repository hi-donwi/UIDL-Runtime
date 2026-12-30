/** Fail-closed public/private decision and Cache-Control for manifest routes (zero runtime dependencies). */
import { isPrivateRoute, isPublicGuestRoute } from "./siteManifestConstants";
import type { SiteManifestAudience, SiteManifestRoute } from "./siteManifest";

export const DEFAULT_PRIVATE_CACHE_CONTROL = "no-store" as const;
export const DEFAULT_PUBLIC_MAX_AGE_SECONDS = 60;
export const DEFAULT_PUBLIC_S_MAX_AGE_SECONDS = 300;

export type PrivateCacheDirective = "no-store" | "private, no-store";

export interface ResolveRouteCacheControlOptions {
  privateDirective?: PrivateCacheDirective;
  maxAgeSeconds?: number;
  sMaxAgeSeconds?: number;
}

function hasRestrictedAudience(audience: SiteManifestAudience): boolean {
  return audience.roles.length > 0 || audience.tiers.length > 0 || audience.permissions.length > 0;
}

/** True unless the route is provably public; a malformed route counts as private. */
export function isEffectivePrivateRoute(route: SiteManifestRoute): boolean {
  if (!route || typeof route.path !== "string" || typeof route.kind !== "string" || !route.audience) return true;
  const { actorKinds, roles, tiers, permissions } = route.audience;
  if (![actorKinds, roles, tiers, permissions].every(Array.isArray)) return true;
  return isPrivateRoute(route) || hasRestrictedAudience(route.audience) || route.cache !== "public" || !isPublicGuestRoute(route);
}

export function resolvePrivateDirective(options?: ResolveRouteCacheControlOptions): PrivateCacheDirective {
  return options?.privateDirective === "private, no-store" ? "private, no-store" : DEFAULT_PRIVATE_CACHE_CONTROL;
}

/** Fail-closed `Cache-Control` resolver; private or restricted routes always get `"no-store"`. */
export function resolveRouteCacheControl(route: SiteManifestRoute, options?: ResolveRouteCacheControlOptions): string {
  const privateDirective = resolvePrivateDirective(options);
  if (isEffectivePrivateRoute(route)) return privateDirective;
  const maxAge = options?.maxAgeSeconds ?? DEFAULT_PUBLIC_MAX_AGE_SECONDS;
  const sMaxAge = options?.sMaxAgeSeconds ?? DEFAULT_PUBLIC_S_MAX_AGE_SECONDS;
  if (!Number.isInteger(maxAge) || maxAge < 0 || !Number.isInteger(sMaxAge) || sMaxAge < 0) return privateDirective;
  return `public, max-age=${maxAge}, s-maxage=${sMaxAge}`;
}
