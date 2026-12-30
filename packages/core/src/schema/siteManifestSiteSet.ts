/**
 * Multi-site workspace collision checks for Site/Portal Manifest sets.
 * Ensures two or more sites in a workspace do not collide on `siteId`,
 * claimed hostnames, or overlapping route namespaces on shared hosts.
 */
import { isSafeRoutePath, normalizeRoutePath } from "./siteManifestConstants";
import { validateSiteManifest, type SiteManifest } from "./siteManifest";

export interface SiteSetEntry {
  manifest: SiteManifest;
  /** Optional hostnames claimed by this site (e.g., `["example.org"]`). */
  hostnames?: readonly string[];
  /** Optional static route namespace prefix claimed by this site (e.g., `"/shop"`). */
  routeNamespace?: string;
}

export type SiteSetIssueCode =
  | "schema_error"
  | "empty_site_set"
  | "duplicate_site_id"
  | "workspace_id_mismatch"
  | "invalid_hostname"
  | "duplicate_hostname"
  | "invalid_route_namespace"
  | "route_namespace_collision";

export interface SiteSetIssue {
  code: SiteSetIssueCode;
  path: string;
  message: string;
}

export interface SiteSetValidationOptions {
  /** Require all sites in the set to share one workspaceId. Defaults to true. */
  requireSameWorkspace?: boolean;
  /** Optional expected workspaceId for every entry. */
  workspaceId?: string;
}

export type SiteSetValidationResult =
  | { ok: true; entries: readonly SiteSetEntry[]; issues: [] }
  | { ok: false; issues: SiteSetIssue[] };

interface ClaimedSite {
  siteId: string;
  namespace: string | null;
  hostnames: readonly string[];
}

const HOSTNAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

function normalizeHostname(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase().replace(/\.$/, "");
  if (!trimmed || trimmed.length > 253 || !HOSTNAME_PATTERN.test(trimmed)) return null;
  return trimmed;
}

function normalizeNamespace(raw: string): string | null {
  if (!isSafeRoutePath(raw) || raw.includes(":") || raw.includes("*")) return null;
  return normalizeRoutePath(raw);
}

function namespacesOverlap(a: string, b: string): boolean {
  if (a === b || a === "/" || b === "/") return true;
  return a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

function normalizeEntryHostnames(issues: SiteSetIssue[], entry: SiteSetEntry, entryIndex: number): string[] {
  const seenInEntry = new Set<string>();
  const normalizedHosts: string[] = [];
  (entry.hostnames ?? []).forEach((rawHost, hostIndex) => {
    const host = normalizeHostname(rawHost);
    if (!host) {
      issues.push({
        code: "invalid_hostname",
        path: `entries[${entryIndex}].hostnames[${hostIndex}]`,
        message: `Invalid hostname "${rawHost}"`,
      });
      return;
    }
    if (seenInEntry.has(host)) {
      issues.push({
        code: "duplicate_hostname",
        path: `entries[${entryIndex}].hostnames[${hostIndex}]`,
        message: `Duplicate hostname "${host}" claimed in site entry`,
      });
      return;
    }
    seenInEntry.add(host);
    normalizedHosts.push(host);
  });
  return normalizedHosts;
}

function checkClaimCollisions(
  issues: SiteSetIssue[],
  current: ClaimedSite,
  entryIndex: number,
  previousClaims: readonly ClaimedSite[],
): void {
  for (const prev of previousClaims) {
    const sharedHost = current.hostnames.find((host) => prev.hostnames.includes(host));
    const hasBothNamespaces = current.namespace !== null && prev.namespace !== null;
    if (sharedHost && !hasBothNamespaces) {
      issues.push({
        code: "duplicate_hostname",
        path: `entries[${entryIndex}].hostnames`,
        message: `Hostname "${sharedHost}" is already claimed by site "${prev.siteId}"`,
      });
      continue;
    }
    if (!hasBothNamespaces || !namespacesOverlap(prev.namespace!, current.namespace!)) continue;
    const shareScope = current.hostnames.length === 0 || prev.hostnames.length === 0 || Boolean(sharedHost);
    if (shareScope) {
      issues.push({
        code: "route_namespace_collision",
        path: `entries[${entryIndex}].routeNamespace`,
        message: `Namespace "${current.namespace}" collides with site "${prev.siteId}" namespace "${prev.namespace}"`,
      });
    }
  }
}

function validateSiteEntry(
  issues: SiteSetIssue[],
  entry: SiteSetEntry,
  entryIndex: number,
  expectedWorkspace: string | undefined,
  seenSiteIds: Set<string>,
  claims: ClaimedSite[],
): void {
  const checked = validateSiteManifest(entry.manifest);
  if (!checked.ok) {
    issues.push(...checked.issues.map((i) => ({ code: "schema_error" as const, path: `entries[${entryIndex}].manifest.${i.path}`, message: i.message })));
    return;
  }
  const { siteId, workspaceId } = checked.manifest;
  if (expectedWorkspace !== undefined && workspaceId !== expectedWorkspace) {
    issues.push({ code: "workspace_id_mismatch", path: `entries[${entryIndex}].manifest.workspaceId`, message: `Expected workspaceId "${expectedWorkspace}", got "${workspaceId}"` });
  }
  if (seenSiteIds.has(siteId)) {
    issues.push({ code: "duplicate_site_id", path: `entries[${entryIndex}].manifest.siteId`, message: `Duplicate siteId "${siteId}" in site set` });
  }
  seenSiteIds.add(siteId);
  const hostnames = normalizeEntryHostnames(issues, entry, entryIndex);
  let namespace: string | null = null;
  if (entry.routeNamespace !== undefined) {
    namespace = normalizeNamespace(entry.routeNamespace);
    if (!namespace) {
      issues.push({ code: "invalid_route_namespace", path: `entries[${entryIndex}].routeNamespace`, message: `Invalid routeNamespace "${entry.routeNamespace}"` });
      return;
    }
  }
  const current: ClaimedSite = { siteId, namespace, hostnames };
  checkClaimCollisions(issues, current, entryIndex, claims);
  claims.push(current);
}

/**
 * Validates that a set of sites in a workspace do not collide on `siteId`,
 * claimed hostnames, or overlapping route namespaces on shared hosts.
 * Sites sharing a hostname are permitted only when their static route namespaces are disjoint.
 */
export function validateSiteSet(
  entries: readonly SiteSetEntry[],
  options?: SiteSetValidationOptions,
): SiteSetValidationResult {
  if (entries.length === 0) {
    return { ok: false, issues: [{ code: "empty_site_set", path: "entries", message: "Site set must contain at least one entry" }] };
  }
  const issues: SiteSetIssue[] = [];
  const firstWorkspace = typeof entries[0]?.manifest?.workspaceId === "string" ? entries[0].manifest.workspaceId : undefined;
  const expectedWorkspace = options?.workspaceId ?? (options?.requireSameWorkspace === false ? undefined : firstWorkspace);
  const seenSiteIds = new Set<string>();
  const claims: ClaimedSite[] = [];
  entries.forEach((entry, entryIndex) => {
    validateSiteEntry(issues, entry, entryIndex, expectedWorkspace, seenSiteIds, claims);
  });
  return issues.length === 0 ? { ok: true, entries, issues: [] } : { ok: false, issues };
}
