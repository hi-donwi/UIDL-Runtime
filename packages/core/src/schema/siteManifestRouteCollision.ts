/**
 * Pure route pattern collision detection for Site/Portal Manifest routes.
 * Detects conflicting dynamic parameter shapes (e.g., `/produk/:slug` vs `/produk/:id`),
 * duplicate parameter names within one route, empty parameter names, and wildcard overlaps.
 * Exact normalized duplicates (including trailing slashes) are handled by `duplicate_route_path`.
 */
import { isSafeRoutePath, normalizeRoutePath, type SiteManifestIssueCode } from "./siteManifestConstants";

export interface RouteCollisionFinding {
  code: SiteManifestIssueCode;
  pathSegments: Array<string | number>;
  message: string;
}

type SegmentKind = "static" | "param" | "wildcard";

interface ParsedSegment {
  kind: SegmentKind;
  raw: string;
  paramName?: string;
}

interface ParsedRoute {
  index: number;
  rawPath: string;
  normalized: string;
  segments: ParsedSegment[];
  signature: string;
  hasWildcard: boolean;
}

function classifySegment(raw: string): ParsedSegment {
  if (raw === "*" || raw.startsWith("*") || raw.endsWith("*")) {
    return { kind: "wildcard", raw };
  }
  if (raw.startsWith(":")) {
    return { kind: "param", raw, paramName: raw.slice(1) };
  }
  return { kind: "static", raw };
}

function parseRoute(path: string, index: number): ParsedRoute {
  const normalized = normalizeRoutePath(path);
  const trimmed = normalized === "/" ? "" : normalized.slice(1);
  const segments = trimmed ? trimmed.split("/").map(classifySegment) : [];
  const signature = segments
    .map((segment) => {
      if (segment.kind === "param") return ":";
      if (segment.kind === "wildcard") return "*";
      return segment.raw;
    })
    .join("/");
  return {
    index,
    rawPath: path,
    normalized,
    segments,
    signature,
    hasWildcard: segments.some((segment) => segment.kind === "wildcard"),
  };
}

function checkSelfParamErrors(route: ParsedRoute): RouteCollisionFinding[] {
  const findings: RouteCollisionFinding[] = [];
  const seen = new Set<string>();
  for (const segment of route.segments) {
    if (segment.kind !== "param") continue;
    const name = segment.paramName ?? "";
    if (!name) {
      findings.push({
        code: "route_pattern_collision",
        pathSegments: ["routes", route.index, "path"],
        message: `Route "${route.rawPath}" contains an empty dynamic parameter segment`,
      });
      continue;
    }
    if (seen.has(name)) {
      findings.push({
        code: "route_pattern_collision",
        pathSegments: ["routes", route.index, "path"],
        message: `Route "${route.rawPath}" repeats dynamic parameter ":${name}"`,
      });
    }
    seen.add(name);
  }
  return findings;
}

function isCoveredByWildcard(wildSegments: readonly ParsedSegment[], otherSegments: readonly ParsedSegment[]): boolean {
  const wildIndex = wildSegments.findIndex((segment) => segment.kind === "wildcard");
  if (wildIndex === -1 || otherSegments.length <= wildIndex) return false;
  for (let i = 0; i < wildIndex; i += 1) {
    const a = wildSegments[i]!;
    const b = otherSegments[i]!;
    if (a.kind === "static" && b.kind === "static" && a.raw !== b.raw) {
      return false;
    }
  }
  return true;
}

function routesCollide(a: ParsedRoute, b: ParsedRoute): boolean {
  if (a.normalized === b.normalized) return false;
  if (a.segments.length === b.segments.length && a.signature === b.signature) {
    return true;
  }
  if (!a.hasWildcard && !b.hasWildcard) return false;
  return isCoveredByWildcard(a.segments, b.segments) || isCoveredByWildcard(b.segments, a.segments);
}

/**
 * Checks a list of routes for dynamic pattern collisions, repeated or empty
 * parameter names, and wildcard/catch-all overlaps.
 */
export function detectRouteCollisions(routes: readonly { path: string }[]): RouteCollisionFinding[] {
  const findings: RouteCollisionFinding[] = [];
  const parsed: ParsedRoute[] = [];
  routes.forEach((route, index) => {
    if (!isSafeRoutePath(route.path)) return;
    const entry = parseRoute(route.path, index);
    findings.push(...checkSelfParamErrors(entry));
    parsed.push(entry);
  });
  for (let i = 1; i < parsed.length; i += 1) {
    const current = parsed[i]!;
    const conflict = parsed.slice(0, i).find((previous) => routesCollide(previous, current));
    if (!conflict) continue;
    findings.push({
      code: "route_pattern_collision",
      pathSegments: ["routes", current.index, "path"],
      message: `Route "${current.rawPath}" collides with existing route pattern "${conflict.rawPath}"`,
    });
  }
  return findings;
}
