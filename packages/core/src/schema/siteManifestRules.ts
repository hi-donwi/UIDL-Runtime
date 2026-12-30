/**
 * Cross-field and safety policy checks for structurally parsed Site/Portal
 * Manifest documents.
 */
import {
  SITE_SECTION_TYPES,
  isPrivateRoute,
  isPublicGuestRoute,
  isSafeCanonicalUrl,
  isSafeRoutePath,
  normalizeRoutePath,
  type SiteCacheMode,
  type SiteManifestIssueCode,
  type SiteManifestValidationOptions,
  type SiteRouteKind,
  type SiteSurface,
} from "./siteManifestConstants";
import { checkNavigationRules, type PolicyNavGroupTarget } from "./siteManifestNavChecks";
import { checkAuthorizedBindingRules, checkUnsafeText, checkViewContextRules } from "./siteManifestPolicyChecks";
import { detectRouteCollisions } from "./siteManifestRouteCollision";

export interface SiteManifestPolicyTarget {
  routes: readonly {
    path: string;
    kind: SiteRouteKind;
    audience: { actorKinds: readonly string[] };
    layout: string;
    viewContext?: { layout: string; surface: SiteSurface };
    sections: readonly {
      type: string;
      binding?: { view?: string; query?: string; columns?: readonly string[] };
      visibility?: string;
      seo?: { title?: string; description?: string; canonical?: string; robots?: string };
    }[];
    cache: SiteCacheMode;
  }[];
  navigation?: readonly PolicyNavGroupTarget[];
  hostCapabilities: { commands: readonly string[] };
}

export interface ManifestRuleFinding {
  code: SiteManifestIssueCode;
  pathSegments: Array<string | number>;
  message: string;
}

function checkSectionColumns(
  findings: ManifestRuleFinding[],
  columns: readonly string[] | undefined,
  sectionPath: Array<string | number>,
  privateColumnSet: ReadonlySet<string> | null,
): void {
  if (!columns) return;
  columns.forEach((column, colIndex) => {
    const colPath = [...sectionPath, "binding", "columns", colIndex];
    checkUnsafeText(findings, column, colPath, "binding.columns");
    if (privateColumnSet?.has(column)) {
      findings.push({
        code: "private_column_exposed",
        pathSegments: colPath,
        message: `Private column "${column}" cannot be bound on a public guest route`,
      });
    }
  });
}

function checkSectionSeo(
  findings: ManifestRuleFinding[],
  seo: SiteManifestPolicyTarget["routes"][number]["sections"][number]["seo"],
  seoPath: Array<string | number>,
): void {
  if (!seo) return;
  checkUnsafeText(findings, seo.title, [...seoPath, "title"], "seo.title");
  checkUnsafeText(findings, seo.description, [...seoPath, "description"], "seo.description");
  checkUnsafeText(findings, seo.robots, [...seoPath, "robots"], "seo.robots");
  if (seo.canonical !== undefined && !isSafeCanonicalUrl(seo.canonical)) {
    findings.push({
      code: "unsafe_canonical_url",
      pathSegments: [...seoPath, "canonical"],
      message: "seo.canonical must be a safe relative path or http(s) URL without markup or scripts",
    });
  }
}

function checkSectionRules(
  findings: ManifestRuleFinding[],
  section: SiteManifestPolicyTarget["routes"][number]["sections"][number],
  sectionPath: Array<string | number>,
  routeActorKinds: readonly string[],
  allowedSectionTypes: ReadonlySet<string>,
  privateColumnSet: ReadonlySet<string> | null,
  options?: SiteManifestValidationOptions,
): void {
  if (!allowedSectionTypes.has(section.type)) {
    findings.push({
      code: "unregistered_section_type",
      pathSegments: [...sectionPath, "type"],
      message: `Unregistered section type "${section.type}"`,
    });
  }
  checkUnsafeText(findings, section.visibility, [...sectionPath, "visibility"], "visibility");
  checkUnsafeText(findings, section.binding?.view, [...sectionPath, "binding", "view"], "binding.view");
  checkUnsafeText(findings, section.binding?.query, [...sectionPath, "binding", "query"], "binding.query");
  checkSectionColumns(findings, section.binding?.columns, sectionPath, privateColumnSet);
  checkAuthorizedBindingRules(findings, routeActorKinds, section.binding, sectionPath, options?.authorizedBindings);
  checkSectionSeo(findings, section.seo, [...sectionPath, "seo"]);
}

function checkRouteRules(
  findings: ManifestRuleFinding[],
  route: SiteManifestPolicyTarget["routes"][number],
  routeIndex: number,
  seenPaths: Set<string>,
  allowedSections: ReadonlySet<string>,
  privateColumns: ReadonlySet<string> | null,
  options?: SiteManifestValidationOptions,
): void {
  const routePath: Array<string | number> = ["routes", routeIndex];
  if (!isSafeRoutePath(route.path)) {
    findings.push({
      code: "unsafe_route_path",
      pathSegments: [...routePath, "path"],
      message: `Unsafe route path "${route.path}"`,
    });
  }
  const normalized = normalizeRoutePath(route.path);
  if (seenPaths.has(normalized)) {
    findings.push({
      code: "duplicate_route_path",
      pathSegments: [...routePath, "path"],
      message: `Duplicate route path "${route.path}"`,
    });
  }
  seenPaths.add(normalized);
  if (isPrivateRoute(route) && route.cache !== "no-store") {
    findings.push({
      code: "private_route_public_cache",
      pathSegments: [...routePath, "cache"],
      message: `Private route "${route.path}" (kind "${route.kind}") must use cache "no-store"`,
    });
  }
  checkUnsafeText(findings, route.layout, [...routePath, "layout"], "layout");
  checkViewContextRules(findings, route, routePath);
  const routePrivateColumns = isPublicGuestRoute(route) ? privateColumns : null;
  route.sections.forEach((section, sectionIndex) => {
    checkSectionRules(findings, section, [...routePath, "sections", sectionIndex], route.audience.actorKinds, allowedSections, routePrivateColumns, options);
  });
}

/** Runs all cross-field and safety policy checks on a structurally parsed manifest. */
export function collectSiteManifestFindings(
  manifest: SiteManifestPolicyTarget,
  options?: SiteManifestValidationOptions,
): ManifestRuleFinding[] {
  const findings: ManifestRuleFinding[] = [];
  const seenPaths = new Set<string>();
  const allowedSections = new Set(options?.allowedSectionTypes ?? SITE_SECTION_TYPES);
  const allowedCommands = options?.allowedCommands ? new Set(options.allowedCommands) : null;
  const privateColumns = options?.privateColumns ? new Set(options.privateColumns) : null;

  manifest.routes.forEach((route, routeIndex) => {
    checkRouteRules(findings, route, routeIndex, seenPaths, allowedSections, privateColumns, options);
  });
  findings.push(...detectRouteCollisions(manifest.routes));
  checkNavigationRules(findings, manifest.navigation, seenPaths);
  manifest.hostCapabilities.commands.forEach((command, cmdIndex) => {
    const cmdPath = ["hostCapabilities", "commands", cmdIndex];
    checkUnsafeText(findings, command, cmdPath, "hostCapabilities.commands");
    if (allowedCommands && !allowedCommands.has(command)) {
      findings.push({
        code: "unregistered_command",
        pathSegments: cmdPath,
        message: `Unregistered host command "${command}"`,
      });
    }
  });
  return findings;
}
