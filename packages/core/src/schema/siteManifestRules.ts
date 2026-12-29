/**
 * Cross-field and safety policy checks for structurally parsed Site/Portal
 * Manifest documents.
 */
import {
  SITE_SECTION_TYPES,
  containsUnsafeMarkupOrScript,
  isPrivateRoute,
  isPublicGuestRoute,
  isSafeCanonicalUrl,
  isSafeRoutePath,
  normalizeRoutePath,
  type SiteCacheMode,
  type SiteManifestIssueCode,
  type SiteManifestValidationOptions,
  type SiteRouteKind,
} from "./siteManifestConstants";

export interface SiteManifestPolicyTarget {
  routes: readonly {
    path: string;
    kind: SiteRouteKind;
    audience: { actorKinds: readonly string[] };
    layout: string;
    sections: readonly {
      type: string;
      binding?: { view?: string; query?: string; columns?: readonly string[] };
      visibility?: string;
      seo?: { title?: string; description?: string; canonical?: string; robots?: string };
    }[];
    cache: SiteCacheMode;
  }[];
  hostCapabilities: { commands: readonly string[] };
}

export interface ManifestRuleFinding {
  code: SiteManifestIssueCode;
  pathSegments: Array<string | number>;
  message: string;
}

function checkUnsafeField(
  findings: ManifestRuleFinding[],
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

function checkSectionColumns(
  findings: ManifestRuleFinding[],
  columns: readonly string[] | undefined,
  sectionPath: Array<string | number>,
  privateColumnSet: ReadonlySet<string> | null,
): void {
  if (!columns) return;
  columns.forEach((column, colIndex) => {
    const colPath = [...sectionPath, "binding", "columns", colIndex];
    checkUnsafeField(findings, column, colPath, "binding.columns");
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
  checkUnsafeField(findings, seo.title, [...seoPath, "title"], "seo.title");
  checkUnsafeField(findings, seo.description, [...seoPath, "description"], "seo.description");
  checkUnsafeField(findings, seo.robots, [...seoPath, "robots"], "seo.robots");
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
  allowedSectionTypes: ReadonlySet<string>,
  privateColumnSet: ReadonlySet<string> | null,
): void {
  if (!allowedSectionTypes.has(section.type)) {
    findings.push({
      code: "unregistered_section_type",
      pathSegments: [...sectionPath, "type"],
      message: `Unregistered section type "${section.type}"`,
    });
  }
  checkUnsafeField(findings, section.visibility, [...sectionPath, "visibility"], "visibility");
  checkUnsafeField(findings, section.binding?.view, [...sectionPath, "binding", "view"], "binding.view");
  checkUnsafeField(findings, section.binding?.query, [...sectionPath, "binding", "query"], "binding.query");
  checkSectionColumns(findings, section.binding?.columns, sectionPath, privateColumnSet);
  checkSectionSeo(findings, section.seo, [...sectionPath, "seo"]);
}

function checkRouteRules(
  findings: ManifestRuleFinding[],
  route: SiteManifestPolicyTarget["routes"][number],
  routeIndex: number,
  seenPaths: Set<string>,
  allowedSections: ReadonlySet<string>,
  privateColumns: ReadonlySet<string> | null,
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
  checkUnsafeField(findings, route.layout, [...routePath, "layout"], "layout");
  const routePrivateColumns = isPublicGuestRoute(route) ? privateColumns : null;
  route.sections.forEach((section, sectionIndex) => {
    checkSectionRules(findings, section, [...routePath, "sections", sectionIndex], allowedSections, routePrivateColumns);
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
    checkRouteRules(findings, route, routeIndex, seenPaths, allowedSections, privateColumns);
  });

  manifest.hostCapabilities.commands.forEach((command, cmdIndex) => {
    const cmdPath = ["hostCapabilities", "commands", cmdIndex];
    checkUnsafeField(findings, command, cmdPath, "hostCapabilities.commands");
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
