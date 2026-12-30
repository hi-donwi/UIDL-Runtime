/** `sitemap.xml` and `robots.txt` for the public routes of a validated manifest. */
import { isEffectivePrivateRoute } from "./siteManifestCacheControl";
import { isSafeRoutePath, normalizeRoutePath } from "./siteManifestConstants";
import type { SiteManifest, SiteManifestRoute } from "./siteManifest";
import { buildRouteSeoMetadata, isPrivateRequestPath } from "./siteManifestSeoMetadata";
import { isIndexableRobots } from "./siteManifestSeoRender";
import { escapeMarkup, parseOrigin } from "./siteManifestSeoText";

const MAX_SITEMAP_URLS = 50_000;

export interface SitemapOptions {
  /** Public http(s) origin of the site, for example `https://www.example.org`. */
  origin: string;
  /** Concrete public pathnames of pattern routes, keyed by the route's `path`. */
  dynamicPaths?: Readonly<Record<string, readonly string[]>>;
}

export interface RobotsTxtOptions {
  origin: string;
  /** Defaults to `/sitemap.xml`. */
  sitemapPath?: string;
}

function requireOrigin(origin: string): string {
  const parsed = parseOrigin(origin);
  if (!parsed) throw new TypeError("origin must be an http(s) URL without credentials");
  return parsed;
}

function isIndexableRoute(route: SiteManifestRoute): boolean {
  return !isEffectivePrivateRoute(route) && isIndexableRobots(buildRouteSeoMetadata(route).robots);
}

function matchesPattern(pattern: string, path: string): boolean {
  const expected = normalizeRoutePath(pattern).split("/");
  const actual = normalizeRoutePath(path).split("/");
  if (expected.length !== actual.length) return false;
  return expected.every((part, i) => (part.startsWith(":") ? actual[i] !== "" : part === actual[i]));
}

function concretePaths(route: SiteManifestRoute, options: SitemapOptions): readonly string[] {
  if (!/\/:|\*/.test(route.path)) return [route.path];
  return (options.dynamicPaths?.[route.path] ?? []).filter(
    (path) => isSafeRoutePath(path) && !/[?#*]|\/:/.test(path) && matchesPattern(route.path, path),
  );
}

/** Lists the canonical, same-origin URLs of every indexable public route. */
export function listSitemapUrls(manifest: SiteManifest, options: SitemapOptions): string[] {
  const origin = requireOrigin(options.origin);
  const hidden = new Set(
    manifest.routes.filter((route) => isEffectivePrivateRoute(route)).map((route) => normalizeRoutePath(route.path)),
  );
  const urls = new Set<string>();
  for (const route of manifest.routes.filter(isIndexableRoute)) {
    for (const path of concretePaths(route, options)) {
      if (hidden.has(normalizeRoutePath(path)) || isPrivateRequestPath(path)) continue;
      const { canonical } = buildRouteSeoMetadata(route, { origin, path });
      if (!canonical) continue;
      const url = new URL(canonical);
      const restricted = hidden.has(normalizeRoutePath(url.pathname)) || isPrivateRequestPath(url.pathname);
      if (url.origin === origin && !restricted) urls.add(url.href);
    }
  }
  if (urls.size > MAX_SITEMAP_URLS) throw new RangeError(`a sitemap holds at most ${MAX_SITEMAP_URLS} URLs`);
  return [...urls];
}

export function buildSitemapXml(manifest: SiteManifest, options: SitemapOptions): string {
  const entries = listSitemapUrls(manifest, options).map((url) => `  <url><loc>${escapeMarkup(url)}</loc></url>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    "</urlset>",
    "",
  ].join("\n");
}

/**
 * Blocks everything when the site has no indexable route. It names no private route
 * beyond the fixed `/portal` area; the others are kept out by `noindex`.
 */
export function buildRobotsTxt(manifest: SiteManifest, options: RobotsTxtOptions): string {
  const origin = requireOrigin(options.origin);
  const sitemapPath = options.sitemapPath ?? "/sitemap.xml";
  if (!isSafeRoutePath(sitemapPath)) throw new TypeError("sitemapPath must be a safe site-relative path");
  if (!manifest.routes.some(isIndexableRoute)) return "User-agent: *\nDisallow: /\n";
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /portal$",
    "Disallow: /portal/",
    "",
    `Sitemap: ${origin}${sitemapPath}`,
    "",
  ].join("\n");
}
