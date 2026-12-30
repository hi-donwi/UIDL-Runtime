/**
 * Navigation validation checks for multi-page Site/Portal Manifest documents:
 * unique group/item IDs, safe localized labels, safe route URLs, and existing route links.
 */
import { containsUnsafeMarkupOrScript, isSafeRoutePath, normalizeRoutePath } from "./siteManifestConstants";
import { checkUnsafeText, type PolicyFinding } from "./siteManifestPolicyChecks";

export interface PolicyNavItemTarget {
  id: string;
  label: { id: string; en: string };
  path: string;
}

export interface PolicyNavGroupTarget {
  id: string;
  label: { id: string; en: string };
  items: readonly PolicyNavItemTarget[];
}

function checkUniqueId(
  findings: PolicyFinding[],
  id: string,
  seen: Set<string>,
  pathSegments: Array<string | number>,
  label: string,
): void {
  if (seen.has(id)) {
    findings.push({
      code: "duplicate_navigation_id",
      pathSegments,
      message: `Duplicate ${label} "${id}"`,
    });
  }
  seen.add(id);
}

function checkNavItem(
  findings: PolicyFinding[],
  item: PolicyNavItemTarget,
  itemPath: Array<string | number>,
  seenItemIds: Set<string>,
  routePaths: ReadonlySet<string>,
): void {
  checkUniqueId(findings, item.id, seenItemIds, [...itemPath, "id"], "navigation item id");
  checkUnsafeText(findings, item.id, [...itemPath, "id"], "navigation.items.id");
  checkUnsafeText(findings, item.label.id, [...itemPath, "label", "id"], "navigation.items.label.id");
  checkUnsafeText(findings, item.label.en, [...itemPath, "label", "en"], "navigation.items.label.en");
  if (!isSafeRoutePath(item.path) || containsUnsafeMarkupOrScript(item.path)) {
    findings.push({
      code: "unsafe_navigation_url",
      pathSegments: [...itemPath, "path"],
      message: `Navigation path "${item.path}" must be a safe site-relative route path`,
    });
    return;
  }
  if (!routePaths.has(normalizeRoutePath(item.path))) {
    findings.push({
      code: "dangling_navigation_link",
      pathSegments: [...itemPath, "path"],
      message: `Navigation item "${item.id}" references unknown route "${item.path}"`,
    });
  }
}

/** Validates navigation groups/items against safety rules and declared manifest routes. */
export function checkNavigationRules(
  findings: PolicyFinding[],
  navigation: readonly PolicyNavGroupTarget[] | undefined,
  routePaths: ReadonlySet<string>,
): void {
  if (!navigation) return;
  const seenGroupIds = new Set<string>();
  const seenItemIds = new Set<string>();
  navigation.forEach((group, groupIndex) => {
    const groupPath: Array<string | number> = ["navigation", groupIndex];
    checkUniqueId(findings, group.id, seenGroupIds, [...groupPath, "id"], "navigation group id");
    checkUnsafeText(findings, group.id, [...groupPath, "id"], "navigation.id");
    checkUnsafeText(findings, group.label.id, [...groupPath, "label", "id"], "navigation.label.id");
    checkUnsafeText(findings, group.label.en, [...groupPath, "label", "en"], "navigation.label.en");
    group.items.forEach((item, itemIndex) => {
      checkNavItem(findings, item, [...groupPath, "items", itemIndex], seenItemIds, routePaths);
    });
  });
}
