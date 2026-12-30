/**
 * Manifest construction and fail-closed validation helpers for `compileB2bPortalPreset`.
 */

import type {
  SiteManifestAudience,
  SiteManifestNavGroup,
  SiteManifestNavItem,
  SiteManifestRoute,
} from "../schema/siteManifest";
import {
  containsUnsafeMarkupOrScript,
  isSafeCanonicalUrl,
  isSafeRoutePath,
  normalizeRoutePath,
} from "../schema/siteManifestConstants.js";
import type { B2bPortalPresetInput, PortalAudienceInput } from "./b2bPortal.js";
import type { ShellNavItem } from "./shell.js";
import type { LocalizedText } from "./types.js";

const GUEST_AUDIENCE: SiteManifestAudience = { actorKinds: ["guest"], tiers: [], roles: [], permissions: [] };
const DEFAULT_PORTAL_AUDIENCE: SiteManifestAudience = { actorKinds: ["portal_user"], tiers: [], roles: ["buyer"], permissions: [] };
const DEFAULT_NAV_GROUP_LABEL: LocalizedText = { id: "Portal", en: "Portal" };
const DEFAULT_DASHBOARD_LABEL: LocalizedText = { id: "Ringkasan", en: "Overview" };

export function toPortalAudience(input: PortalAudienceInput | undefined): SiteManifestAudience {
  if (!input) return DEFAULT_PORTAL_AUDIENCE;
  return {
    actorKinds: [...input.actorKinds],
    tiers: [...(input.tiers ?? [])],
    roles: [...(input.roles ?? [])],
    permissions: [...(input.permissions ?? [])],
  };
}

export function validatePortalBaseInput(
  input: B2bPortalPresetInput,
  authRoute: string,
  dashboardRoute: string,
  portalAudience: SiteManifestAudience,
): string[] {
  const problems: string[] = [];
  const textChecks: Array<[string, string]> = [
    ["siteId", input.siteId],
    ["workspaceId", input.workspaceId],
    ["brand.name.id", input.brand.name.id],
    ["brand.name.en", input.brand.name.en],
  ];
  for (const [label, value] of textChecks) {
    if (!value.trim() || containsUnsafeMarkupOrScript(value)) {
      problems.push(`[unsafe_markup_or_script] ${label} is empty or unsafe`);
    }
  }
  if (input.brand.logo !== undefined && !isSafeCanonicalUrl(input.brand.logo)) {
    problems.push("[unsafe_canonical_url] brand.logo is unsafe");
  }
  if (!isSafeRoutePath(authRoute) || !isSafeRoutePath(dashboardRoute)) {
    problems.push("[unsafe_route_path] authRoute and basePath must be safe site-relative route paths");
  }
  if (portalAudience.actorKinds.length === 0) {
    problems.push("[unauthorized_binding] audience.actorKinds must include at least one actor kind");
  }
  const commands = new Set(input.hostCapabilities.commands);
  if (!commands.has(input.signInCommand)) {
    problems.push(`[unregistered_command] signInCommand "${input.signInCommand}" is not in hostCapabilities.commands`);
  }
  if (!commands.has(input.signOutCommand)) {
    problems.push(`[unregistered_command] signOutCommand "${input.signOutCommand}" is not in hostCapabilities.commands`);
  }
  return problems;
}

function buildBinding(view: string, query: string | undefined, columns: readonly string[] | undefined) {
  return { view, ...(query ? { query } : {}), ...(columns ? { columns: [...columns] } : {}) };
}

export function buildPortalManifestRoutes(
  input: B2bPortalPresetInput,
  authRoute: string,
  dashboardRoute: string,
  portalAudience: SiteManifestAudience,
): SiteManifestRoute[] {
  const auth: SiteManifestRoute = {
    path: authRoute,
    kind: "auth",
    audience: GUEST_AUDIENCE,
    layout: "auth-card",
    viewContext: { layout: "auth-card", surface: "auth" },
    sections: [{ type: "form" }],
    cache: "no-store",
  };
  const dashboard: SiteManifestRoute = {
    path: dashboardRoute,
    kind: "portal",
    audience: portalAudience,
    layout: "portal-shell",
    viewContext: { layout: "portal-shell", surface: "portal" },
    sections: [{ type: "dashboard" }],
    cache: "no-store",
  };
  const lists: SiteManifestRoute[] = input.lists.map((item) => ({
    path: normalizeRoutePath(item.path),
    kind: "portal",
    audience: portalAudience,
    layout: "portal-shell",
    viewContext: { layout: "portal-shell", surface: "portal" },
    sections: [{ type: "list", binding: buildBinding(item.view ?? item.meta.name, item.query, item.columns ?? item.meta.columns.map((c) => c.field)) }],
    cache: "no-store",
  }));
  const forms: SiteManifestRoute[] = (input.forms ?? []).map((item) => ({
    path: normalizeRoutePath(item.path),
    kind: "form",
    audience: portalAudience,
    layout: "portal-shell",
    viewContext: { layout: "portal-shell", surface: "portal" },
    sections: [{ type: "form", binding: buildBinding(item.view ?? item.meta.name, item.query, item.columns ?? item.meta.fields.map((f) => f.key)) }],
    cache: "no-store",
  }));
  return [auth, dashboard, ...lists, ...forms];
}

export function buildPortalNavigation(
  input: B2bPortalPresetInput,
  dashboardRoute: string,
  portalAudience: SiteManifestAudience,
): { navGroups: SiteManifestNavGroup[]; shellItems: ShellNavItem[] } {
  const dashboardLabel = input.dashboardNavLabel ?? DEFAULT_DASHBOARD_LABEL;
  const shellItems: ShellNavItem[] = [{ id: "dashboard", label: dashboardLabel, route: dashboardRoute }];
  const navItems: SiteManifestNavItem[] = [{ id: "dashboard", label: dashboardLabel, path: dashboardRoute, audience: portalAudience }];
  for (const item of input.lists) {
    const path = normalizeRoutePath(item.path);
    shellItems.push({ id: `list-${item.meta.name}`, label: item.navLabel, route: path, icon: item.icon, permission: item.permission });
    navItems.push({ id: `list-${item.meta.name}`, label: item.navLabel, path, audience: portalAudience });
  }
  for (const item of input.forms ?? []) {
    if (!item.navLabel) continue;
    const path = normalizeRoutePath(item.path);
    shellItems.push({ id: `form-${item.meta.name}`, label: item.navLabel, route: path, icon: item.icon, permission: item.permission });
    navItems.push({ id: `form-${item.meta.name}`, label: item.navLabel, path, audience: portalAudience });
  }
  return {
    shellItems,
    navGroups: [{ id: "portal-main", label: input.navGroupLabel ?? DEFAULT_NAV_GROUP_LABEL, audience: portalAudience, items: navItems }],
  };
}
