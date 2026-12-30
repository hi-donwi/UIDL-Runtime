/**
 * Fail-closed validation helpers for `compileCatalogPage`.
 * Reuses the zero-dependency Site/Portal Manifest safety predicates and rules.
 */

import {
  containsUnsafeMarkupOrScript,
  isSafeCanonicalUrl,
  isSafeRoutePath,
} from "../schema/siteManifestConstants.js";
import { collectSiteManifestFindings, type SiteManifestPolicyTarget } from "../schema/siteManifestRules.js";
import type { CatalogPageMeta, CompileCatalogOptions } from "./catalog.js";
import type { LocalizedText } from "./types.js";

/** Sensitive column names blocked on public guest catalog views by default. */
export const CATALOG_DEFAULT_PRIVATE_COLUMNS: readonly string[] = [
  "cost",
  "unit_cost",
  "cost_price",
  "cogs",
  "hpp",
  "margin",
  "gross_margin",
  "profit",
  "supplier_cost",
  "internal_note",
  "internal_notes",
  "private_note",
  "private_notes",
  "secret",
  "token",
  "password",
  "api_key",
] as const;

const NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/;

function localizedEntries(label: string, text: LocalizedText | undefined): Array<[string, string | undefined]> {
  return text ? [[`${label}.id`, text.id], [`${label}.en`, text.en]] : [];
}

function collectTextProblems(entries: Array<[string, string | undefined]>): string[] {
  const problems: string[] = [];
  for (const [label, value] of entries) {
    if (value !== undefined && containsUnsafeMarkupOrScript(value)) {
      problems.push(`[unsafe_markup_or_script] ${label}: raw HTML, scripts, or dangerous URL schemes are forbidden`);
    }
  }
  return problems;
}

function collectLinkProblems(meta: CatalogPageMeta): string[] {
  const problems: string[] = [];
  const links = [
    ...(meta.nav ?? []),
    ...(meta.footer?.links ?? []),
    ...(meta.hero.primary ? [meta.hero.primary] : []),
    ...(meta.hero.secondary ? [meta.hero.secondary] : []),
  ];
  for (const link of links) {
    if (!isSafeRoutePath(link.route)) {
      problems.push(`[unsafe_route_path] link route "${link.route}" is not a safe site-relative route`);
    }
    problems.push(...collectTextProblems(localizedEntries("link.label", link.label)));
  }
  return problems;
}

function collectCatalogTextEntries(meta: CatalogPageMeta): Array<[string, string | undefined]> {
  const entries: Array<[string, string | undefined]> = [
    ["meta.brand.name", meta.brand.name],
    ...localizedEntries("meta.hero.badge", meta.hero.badge),
    ...localizedEntries("meta.hero.title", meta.hero.title),
    ...localizedEntries("meta.hero.subtitle", meta.hero.subtitle),
    ...localizedEntries("meta.searchPlaceholder", meta.searchPlaceholder),
    ...localizedEntries("meta.emptyState.title", meta.emptyState?.title),
    ...localizedEntries("meta.emptyState.body", meta.emptyState?.body),
    ...localizedEntries("meta.footer.text", meta.footer?.text),
  ];
  for (const metric of meta.summary ?? []) {
    entries.push(...localizedEntries("meta.summary.label", metric.label), ["meta.summary.value", metric.value]);
  }
  for (const filter of meta.filters ?? []) {
    entries.push(...localizedEntries(`meta.filters.${filter.field}.label`, filter.label));
    for (const opt of filter.options ?? []) {
      entries.push(...localizedEntries(`meta.filters.${filter.field}.option`, opt.label), [`meta.filters.${filter.field}.value`, opt.value]);
    }
  }
  for (const [col, label] of Object.entries(meta.binding.columnLabels ?? {})) {
    entries.push(...localizedEntries(`meta.binding.columnLabels.${col}`, label));
  }
  return entries;
}

/** Validates catalog metadata, URLs, links, and localized text against unsafe markup. */
export function validateCatalogMetadata(meta: CatalogPageMeta, route: string): string[] {
  const problems: string[] = [];
  if (!NAME_PATTERN.test(meta.name)) {
    problems.push(`meta.name "${meta.name}" must start with a letter and use letters, digits, "_", or "-"`);
  }
  if (!isSafeRoutePath(route)) {
    problems.push(`[unsafe_route_path] meta.route "${route}" is not a safe site-relative route`);
  }
  if (meta.brand.logo !== undefined && !isSafeCanonicalUrl(meta.brand.logo)) {
    problems.push("[unsafe_canonical_url] meta.brand.logo is unsafe");
  }
  if (meta.hero.image !== undefined && !isSafeCanonicalUrl(meta.hero.image)) {
    problems.push("[unsafe_canonical_url] meta.hero.image is unsafe");
  }
  return [...problems, ...collectLinkProblems(meta), ...collectTextProblems(collectCatalogTextEntries(meta))];
}

function checkFieldAllowlist(
  fields: readonly string[],
  label: string,
  privateLower: ReadonlySet<string>,
  allowedSet: ReadonlySet<string> | null,
): string[] {
  const problems: string[] = [];
  for (const field of fields) {
    if (!field.trim() || containsUnsafeMarkupOrScript(field)) {
      problems.push(`[unsafe_markup_or_script] ${label} "${field}" is empty or unsafe`);
    } else if (privateLower.has(field.trim().toLowerCase())) {
      problems.push(`[private_column_exposed] ${label} "${field}" is forbidden on a public catalog view`);
    } else if (allowedSet && !allowedSet.has(field)) {
      problems.push(`[unauthorized_binding] ${label} "${field}" is not in allowedColumns`);
    }
  }
  return problems;
}

/** Validates public view allowlist, private column exclusions, and SiteManifest rules. */
export function validateCatalogBinding(meta: CatalogPageMeta, options: CompileCatalogOptions, route: string): string[] {
  const { binding } = meta;
  const problems: string[] = [];
  if (!options.hostCapabilities.collections.includes(binding.view)) {
    problems.push(`[unknown_collection] binding.view "${binding.view}" is not in hostCapabilities.collections`);
  }
  if (binding.columns.length === 0) {
    problems.push("meta.binding.columns must declare at least one public column");
  }
  const privateList = [...CATALOG_DEFAULT_PRIVATE_COLUMNS, ...(options.privateColumns ?? [])];
  const privateLower = new Set(privateList.map((col) => col.trim().toLowerCase()));
  const allowedSet = options.allowedColumns ? new Set(options.allowedColumns) : null;
  problems.push(
    ...checkFieldAllowlist(binding.columns, "binding.columns", privateLower, allowedSet),
    ...checkFieldAllowlist((meta.filters ?? []).map((f) => f.field), "filter field", privateLower, allowedSet),
  );
  const layout = meta.layout === "list" ? "catalog-list" : "catalog-grid";
  const probeManifest: SiteManifestPolicyTarget = {
    routes: [{
      path: route,
      kind: "page",
      audience: { actorKinds: ["guest"] },
      layout,
      viewContext: { layout, surface: "public" },
      sections: [{ type: "list", binding: { view: binding.view, ...(binding.query ? { query: binding.query } : {}), columns: binding.columns } }],
      cache: "public",
    }],
    hostCapabilities: { commands: options.hostCapabilities.commands },
  };
  for (const finding of collectSiteManifestFindings(probeManifest, {
    allowedCommands: options.hostCapabilities.commands,
    privateColumns: privateList,
    authorizedBindings: options.authorizedBindings,
  })) {
    problems.push(`[${finding.code}] ${finding.pathSegments.join(".")}: ${finding.message}`);
  }
  return problems;
}
