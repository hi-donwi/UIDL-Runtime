/** Static and SSR output: escaped `<head>` markup plus the response headers that go with it. */
import {
  isEffectivePrivateRoute,
  resolvePrivateDirective,
  resolveRouteCacheControl,
  type ResolveRouteCacheControlOptions,
} from "./siteManifestCacheControl";
import type { SiteManifestRoute } from "./siteManifest";
import { serializeSafeJsonLd } from "./siteManifestJsonLd";
import {
  buildRouteSeoMetadata,
  isPrivateRequestPath,
  type BuildRouteSeoMetadataOptions,
  type RouteSeoMetadata,
} from "./siteManifestSeoMetadata";
import { escapeMarkup } from "./siteManifestSeoText";

export type RenderRouteSeoOptions = BuildRouteSeoMetadataOptions & ResolveRouteCacheControlOptions;

export interface RenderedRouteSeo {
  /** False for private routes and for public routes marked `noindex`. */
  indexable: boolean;
  metadata: RouteSeoMetadata;
  headHtml: string;
  headers: { "Cache-Control": string; "X-Robots-Tag"?: string };
}

export function isIndexableRobots(robots: string): boolean {
  return !/\b(?:noindex|none)\b/i.test(robots);
}

function metaTag(attribute: "name" | "property", key: string, value: string | undefined): string[] {
  return value ? [`<meta ${attribute}="${key}" content="${escapeMarkup(value)}">`] : [];
}

function openGraphTags(og: NonNullable<RouteSeoMetadata["og"]>): string[] {
  return [
    ...metaTag("property", "og:type", og.type),
    ...metaTag("property", "og:title", og.title),
    ...metaTag("property", "og:description", og.description),
    ...metaTag("property", "og:url", og.url),
    ...metaTag("property", "og:image", og.image),
    ...metaTag("property", "og:locale", og.locale),
    ...metaTag("name", "twitter:card", og.image ? "summary_large_image" : "summary"),
  ];
}

/** Renders metadata as escaped `<head>` tags, one per line. */
export function renderSeoHeadHtml(metadata: RouteSeoMetadata): string {
  const { title, description, robots, canonical, og, jsonLd } = metadata;
  return [
    ...(title ? [`<title>${escapeMarkup(title)}</title>`] : []),
    ...metaTag("name", "description", description),
    ...metaTag("name", "robots", robots),
    ...(canonical ? [`<link rel="canonical" href="${escapeMarkup(canonical)}">`] : []),
    ...(og ? openGraphTags(og) : []),
    ...(jsonLd ?? []).map((block) => `<script type="application/ld+json">${serializeSafeJsonLd(block)}</script>`),
  ].join("\n");
}

/** Resolves metadata, head markup, and headers for one request from the same privacy decision. */
export function renderRouteSeo(route: SiteManifestRoute, options: RenderRouteSeoOptions = {}): RenderedRouteSeo {
  const isPrivate = isEffectivePrivateRoute(route) || isPrivateRequestPath(options.path);
  const metadata = buildRouteSeoMetadata(route, options);
  const indexable = !isPrivate && isIndexableRobots(metadata.robots);
  const headers: RenderedRouteSeo["headers"] = {
    "Cache-Control": isPrivate ? resolvePrivateDirective(options) : resolveRouteCacheControl(route, options),
  };
  if (!indexable) headers["X-Robots-Tag"] = metadata.robots;
  return { indexable, metadata, headHtml: renderSeoHeadHtml(metadata), headers };
}
