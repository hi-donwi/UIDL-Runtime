/**
 * Revision transition validation for Site/Portal Manifest documents.
 * Rejects stale/regressed generations unless explicit rollback is allowed,
 * and flags breaking route removals or kind changes.
 */
import { normalizeRoutePath } from "./siteManifestConstants";
import { validateSiteManifest, type SiteManifest } from "./siteManifest";

export type ManifestRevisionIssueCode =
  | "schema_error"
  | "site_id_mismatch"
  | "workspace_id_mismatch"
  | "stale_generation"
  | "breaking_route_removed"
  | "breaking_route_kind_changed";

export interface ManifestRevisionIssue {
  code: ManifestRevisionIssueCode;
  path: string;
  message: string;
}

export interface ManifestRevisionOptions {
  /** Explicitly allow generation <= previous (rollback). Defaults to false. */
  allowRollback?: boolean;
  /** Explicitly allow removing routes or changing an existing route kind. Defaults to false. */
  allowBreakingChanges?: boolean;
}

export type ManifestRevisionResult =
  | { ok: true; previous: SiteManifest; next: SiteManifest; isRollback: boolean; issues: [] }
  | { ok: false; issues: ManifestRevisionIssue[] };

function checkBreakingRouteChanges(
  issues: ManifestRevisionIssue[],
  previous: SiteManifest,
  next: SiteManifest,
): void {
  const nextByPath = new Map(
    next.routes.map((route, index) => [normalizeRoutePath(route.path), { route, index }]),
  );
  previous.routes.forEach((prevRoute, prevIndex) => {
    const match = nextByPath.get(normalizeRoutePath(prevRoute.path));
    if (!match) {
      issues.push({
        code: "breaking_route_removed",
        path: `routes[${prevIndex}].path`,
        message: `Route "${prevRoute.path}" was removed without allowBreakingChanges`,
      });
      return;
    }
    if (match.route.kind !== prevRoute.kind) {
      issues.push({
        code: "breaking_route_kind_changed",
        path: `routes[${match.index}].kind`,
        message: `Route "${prevRoute.path}" changed kind from "${prevRoute.kind}" to "${match.route.kind}"`,
      });
    }
  });
}

function checkRevisionIdentityAndGeneration(
  issues: ManifestRevisionIssue[],
  prev: SiteManifest,
  curr: SiteManifest,
  options?: ManifestRevisionOptions,
): boolean {
  if (prev.siteId !== curr.siteId) {
    issues.push({
      code: "site_id_mismatch",
      path: "siteId",
      message: `siteId changed from "${prev.siteId}" to "${curr.siteId}"`,
    });
  }
  if (prev.workspaceId !== curr.workspaceId) {
    issues.push({
      code: "workspace_id_mismatch",
      path: "workspaceId",
      message: `workspaceId changed from "${prev.workspaceId}" to "${curr.workspaceId}"`,
    });
  }
  const isRollback = curr.generation < prev.generation && Boolean(options?.allowRollback);
  if (curr.generation <= prev.generation && !options?.allowRollback) {
    issues.push({
      code: "stale_generation",
      path: "generation",
      message: `Generation ${curr.generation} must exceed previous generation ${prev.generation}`,
    });
  }
  return isRollback;
}

/**
 * Validates a manifest revision transition (`previous` -> `next`).
 * Rejects stale/regressed generations unless `allowRollback` is true, and
 * rejects breaking route removals or kind changes unless `allowBreakingChanges`
 * is true (or during an explicit rollback to an older generation).
 */
export function validateManifestRevision(
  previous: SiteManifest,
  next: SiteManifest,
  options?: ManifestRevisionOptions,
): ManifestRevisionResult {
  const issues: ManifestRevisionIssue[] = [];
  const prevCheck = validateSiteManifest(previous);
  const nextCheck = validateSiteManifest(next);
  if (!prevCheck.ok) {
    issues.push(...prevCheck.issues.map((i) => ({ code: "schema_error" as const, path: `previous.${i.path}`, message: i.message })));
  }
  if (!nextCheck.ok) {
    issues.push(...nextCheck.issues.map((i) => ({ code: "schema_error" as const, path: `next.${i.path}`, message: i.message })));
  }
  if (issues.length > 0 || !prevCheck.ok || !nextCheck.ok) {
    return { ok: false, issues };
  }
  const isRollback = checkRevisionIdentityAndGeneration(issues, prevCheck.manifest, nextCheck.manifest, options);
  if (!options?.allowBreakingChanges && !isRollback) {
    checkBreakingRouteChanges(issues, prevCheck.manifest, nextCheck.manifest);
  }
  return issues.length === 0
    ? { ok: true, previous: prevCheck.manifest, next: nextCheck.manifest, isRollback, issues: [] }
    : { ok: false, issues };
}
