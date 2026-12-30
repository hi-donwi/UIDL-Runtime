/**
 * Builds sanitized SEO metadata for one manifest route. `content` is the SSR
 * hook: the host passes text taken from its public projection of the record.
 */
import { isEffectivePrivateRoute } from "./siteManifestCacheControl";
import { isPrivateRoute, isSafeRoutePath } from "./siteManifestConstants";
import type { SiteManifestRoute } from "./siteManifest";
import type { SiteManifestSeo } from "./siteManifestSeoSchema";
import { findJsonLdProblem } from "./siteManifestJsonLd";
import { resolvePublicUrl, sanitizeRobots, sanitizeText, type SiteOgType } from "./siteManifestSeoText";

export const DEFAULT_PRIVATE_ROBOTS = "noindex, nofollow" as const;
export const DEFAULT_PUBLIC_ROBOTS = "index, follow" as const;

export type SiteSeoLocale = "id" | "en";
const OG_LOCALES: Readonly<Record<SiteSeoLocale, string>> = { id: "id_ID", en: "en_US" };
const MAX_JSON_LD_BLOCKS = 10;

export interface RouteSeoOpenGraph {
  title?: string;
  description?: string;
  url?: string;
  type?: SiteOgType;
  image?: string;
  locale?: string;
}

export interface RouteSeoMetadata {
  title?: string;
  description?: string;
  canonical?: string;
  robots: string;
  og?: RouteSeoOpenGraph;
  jsonLd?: Record<string, unknown>[];
}

export interface RouteSeoContent {
  title?: string;
  description?: string;
  canonical?: string;
  image?: string;
  jsonLd?: readonly Record<string, unknown>[];
}

export interface BuildRouteSeoMetadataOptions {
  defaultTitle?: string;
  defaultDescription?: string;
  origin?: string;
  ogType?: SiteOgType;
  defaultPublicRobots?: string;
  locale?: SiteSeoLocale;
  /** Concrete public pathname of the request, without query or fragment. */
  path?: string;
  content?: RouteSeoContent;
  /** Extra private field names that JSON-LD must not contain. */
  privateKeys?: readonly string[];
}

/** True when the requested pathname itself lies in a private area. */
export function isPrivateRequestPath(path: string | undefined): boolean {
  return typeof path === "string" && isPrivateRoute({ path, kind: "page" });
}

function sectionSeo(route: SiteManifestRoute): SiteManifestSeo[] {
  if (!Array.isArray(route.sections)) return [];
  return route.sections.flatMap((section) => (section?.seo ? [section.seo] : []));
}

function firstDefined(blocks: readonly SiteManifestSeo[], read: (seo: SiteManifestSeo) => string | undefined): string | undefined {
  return blocks.map(read).find((value) => typeof value === "string");
}

function pickText(route: SiteManifestRoute, key: "title" | "description", options: BuildRouteSeoMetadataOptions): string | undefined {
  const blocks = sectionSeo(route);
  const { locale } = options;
  const localized = locale ? firstDefined(blocks, (seo) => seo.locales?.[locale]?.[key]) : undefined;
  const fallback = key === "title" ? options.defaultTitle : options.defaultDescription;
  return (
    sanitizeText(options.content?.[key]) ??
    sanitizeText(localized) ??
    sanitizeText(firstDefined(blocks, (seo) => seo[key])) ??
    sanitizeText(fallback)
  );
}

function pickCanonical(route: SiteManifestRoute, options: BuildRouteSeoMetadataOptions): string | undefined {
  const { path, origin, content } = options;
  const concrete = path && isSafeRoutePath(path) && !/[?#]/.test(path) ? path : undefined;
  // On a pattern route one fixed manifest canonical would merge every record into one page.
  const isPattern = /\/:|\*/.test(route.path);
  const declared = isPattern && concrete ? undefined : firstDefined(sectionSeo(route), (seo) => seo.canonical);
  return resolvePublicUrl(content?.canonical ?? declared ?? concrete, origin);
}

function pickJsonLd(route: SiteManifestRoute, options: BuildRouteSeoMetadataOptions): Record<string, unknown>[] {
  const blocks = options.content?.jsonLd ?? sectionSeo(route).flatMap((seo) => seo.jsonLd ?? []);
  return blocks
    .filter((block) => findJsonLdProblem(block, { privateKeys: options.privateKeys }) === null)
    .slice(0, MAX_JSON_LD_BLOCKS);
}

function buildOpenGraph(
  meta: RouteSeoMetadata,
  image: string | undefined,
  type: SiteOgType,
  locale: SiteSeoLocale | undefined,
): RouteSeoOpenGraph | undefined {
  const og: RouteSeoOpenGraph = {};
  if (meta.title) og.title = meta.title;
  if (meta.description) og.description = meta.description;
  if (meta.canonical) og.url = meta.canonical;
  if (image) og.image = image;
  if (Object.keys(og).length === 0) return undefined;
  og.type = type;
  if (locale && OG_LOCALES[locale]) og.locale = OG_LOCALES[locale];
  return og;
}

/** Builds sanitized SEO metadata; private routes always return `{ robots: "noindex, nofollow" }`. */
export function buildRouteSeoMetadata(route: SiteManifestRoute, options: BuildRouteSeoMetadataOptions = {}): RouteSeoMetadata {
  if (isEffectivePrivateRoute(route) || isPrivateRequestPath(options.path)) return { robots: DEFAULT_PRIVATE_ROBOTS };
  const blocks = sectionSeo(route);
  const fallbackRobots = sanitizeRobots(options.defaultPublicRobots, DEFAULT_PUBLIC_ROBOTS);
  const result: RouteSeoMetadata = { robots: sanitizeRobots(firstDefined(blocks, (seo) => seo.robots), fallbackRobots) };
  const title = pickText(route, "title", options);
  const description = pickText(route, "description", options);
  const canonical = pickCanonical(route, options);
  if (title) result.title = title;
  if (description) result.description = description;
  if (canonical) result.canonical = canonical;
  const image = resolvePublicUrl(options.content?.image ?? firstDefined(blocks, (seo) => seo.og?.image), options.origin);
  const type = blocks.find((seo) => seo.og?.type)?.og?.type ?? options.ogType ?? "website";
  const og = buildOpenGraph(result, image, type, options.locale);
  if (og) result.og = og;
  const jsonLd = pickJsonLd(route, options);
  if (jsonLd.length > 0) result.jsonLd = jsonLd;
  return result;
}
