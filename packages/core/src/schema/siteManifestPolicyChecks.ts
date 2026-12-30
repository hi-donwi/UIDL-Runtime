/**
 * Policy checks for Site/Portal Manifest route view contexts and
 * per-audience Kerangka view/query/column binding allowlists.
 */
import {
  containsUnsafeMarkupOrScript,
  normalizeRoutePath,
  type SiteManifestAuthorizedBindings,
  type SiteManifestBindingAllowlist,
  type SiteManifestIssueCode,
  type SiteRouteKind,
  type SiteSurface,
} from "./siteManifestConstants";

export interface PolicyFinding {
  code: SiteManifestIssueCode;
  pathSegments: Array<string | number>;
  message: string;
}

export interface PolicyBindingTarget {
  view?: string;
  query?: string;
  columns?: readonly string[];
}

/** Shared unsafe-markup/script guard for string fields. */
export function checkUnsafeText(
  findings: PolicyFinding[],
  value: string | undefined,
  pathSegments: Array<string | number>,
  label: string,
): void {
  if (value !== undefined && containsUnsafeMarkupOrScript(value)) {
    findings.push({
      code: "unsafe_markup_or_script",
      pathSegments,
      message: `${label} must not contain raw HTML, scripts, or dangerous URL schemes`,
    });
  }
}

/** Validates optional route-level `viewContext` layout and surface compatibility. */
export function checkViewContextRules(
  findings: PolicyFinding[],
  route: { path: string; kind: SiteRouteKind; viewContext?: { layout: string; surface: SiteSurface } },
  routePath: Array<string | number>,
): void {
  const ctx = route.viewContext;
  if (!ctx) return;
  checkUnsafeText(findings, ctx.layout, [...routePath, "viewContext", "layout"], "viewContext.layout");
  const normalized = normalizeRoutePath(route.path);
  const isPortalPath = normalized === "/portal" || normalized.startsWith("/portal/");
  if (route.kind === "auth" && ctx.surface !== "auth") {
    findings.push({
      code: "invalid_view_context_surface",
      pathSegments: [...routePath, "viewContext", "surface"],
      message: `Auth route "${route.path}" must declare viewContext.surface "auth"`,
    });
  }
  if ((route.kind === "portal" || isPortalPath) && ctx.surface !== "portal") {
    findings.push({
      code: "invalid_view_context_surface",
      pathSegments: [...routePath, "viewContext", "surface"],
      message: `Portal route "${route.path}" must declare viewContext.surface "portal"`,
    });
  }
}

function checkColumnsAgainstAllowlist(
  findings: PolicyFinding[],
  binding: PolicyBindingTarget,
  sectionPath: Array<string | number>,
  actorKind: string,
  allowlist: SiteManifestBindingAllowlist,
): void {
  if (!binding.columns) return;
  const forbidden = new Set(allowlist.privateColumns ?? []);
  const allowedByView = allowlist.columns && binding.view ? allowlist.columns[binding.view] : undefined;
  const allowedColumns = allowedByView ? new Set(allowedByView) : null;
  binding.columns.forEach((column, colIndex) => {
    const colPath = [...sectionPath, "binding", "columns", colIndex];
    if (forbidden.has(column)) {
      findings.push({
        code: "private_column_exposed",
        pathSegments: colPath,
        message: `Column "${column}" is forbidden for audience "${actorKind}"`,
      });
      return;
    }
    if (allowlist.columns && (!allowedColumns || !allowedColumns.has(column))) {
      findings.push({
        code: "unauthorized_binding",
        pathSegments: colPath,
        message: `Column "${column}" is not allowed on view "${binding.view ?? ""}" for audience "${actorKind}"`,
      });
    }
  });
}

function checkBindingForAudience(
  findings: PolicyFinding[],
  binding: PolicyBindingTarget,
  sectionPath: Array<string | number>,
  actorKind: string,
  allowlist: SiteManifestBindingAllowlist,
): void {
  if (binding.view !== undefined && !(allowlist.views ?? []).includes(binding.view)) {
    findings.push({
      code: "unauthorized_binding",
      pathSegments: [...sectionPath, "binding", "view"],
      message: `View "${binding.view}" is not authorized for audience "${actorKind}"`,
    });
  }
  if (binding.query !== undefined && !(allowlist.queries ?? []).includes(binding.query)) {
    findings.push({
      code: "unauthorized_binding",
      pathSegments: [...sectionPath, "binding", "query"],
      message: `Query "${binding.query}" is not authorized for audience "${actorKind}"`,
    });
  }
  checkColumnsAgainstAllowlist(findings, binding, sectionPath, actorKind, allowlist);
}

/** Validates a section binding against every actorKind declared on its route (fail-closed). */
export function checkAuthorizedBindingRules(
  findings: PolicyFinding[],
  actorKinds: readonly string[],
  binding: PolicyBindingTarget | undefined,
  sectionPath: Array<string | number>,
  authorizedBindings: SiteManifestAuthorizedBindings | undefined,
): void {
  if (!authorizedBindings || !binding) return;
  if (actorKinds.length === 0) {
    findings.push({
      code: "unauthorized_binding",
      pathSegments: [...sectionPath, "binding"],
      message: "Section binding cannot be authorized for a route with no actorKinds",
    });
    return;
  }
  for (const actorKind of actorKinds) {
    const allowlist = authorizedBindings.byAudience[actorKind] ?? authorizedBindings.byAudience["*"];
    if (!allowlist) {
      findings.push({
        code: "unauthorized_binding",
        pathSegments: [...sectionPath, "binding"],
        message: `No binding allowlist configured for audience "${actorKind}"`,
      });
      continue;
    }
    checkBindingForAudience(findings, binding, sectionPath, actorKind, allowlist);
  }
}
