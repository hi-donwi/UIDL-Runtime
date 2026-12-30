/**
 * Generic authenticated B2B portal preset.
 *
 * Emits both a validated multi-page `SiteManifest` (`cache: "no-store"` on every
 * portal, auth, and form route) and starter page documents compiled through the
 * official recipes (`compileAuthPage`, `compileDashboardPage`, `compileListPage`,
 * `compileFormPage`, and `wrapInShell`).
 */

import type { SiteManifest, SiteManifestEditor } from "../schema/siteManifest";
import type { SiteManifestAuthorizedBindings } from "../schema/siteManifestConstants.js";
import { SITE_MANIFEST_VERSION, normalizeRoutePath } from "../schema/siteManifestConstants.js";
import { collectSiteManifestFindings } from "../schema/siteManifestRules.js";
import type { UIDLDocument } from "../types";
import { compileAuthPage } from "./auth.js";
import {
  buildPortalManifestRoutes,
  buildPortalNavigation,
  toPortalAudience,
  validatePortalBaseInput,
} from "./b2bPortalManifest.js";
import { compileDashboardPage } from "./dashboard.js";
import { compileFormPage } from "./form.js";
import { compileListPage } from "./list.js";
import { wrapInShell, type ShellMeta } from "./shell.js";
import type { DashboardPageMeta, FormPageMeta, HostCapabilities, ListPageMeta, LocalizedText, UiPolicy } from "./types.js";

export interface PortalAudienceInput {
  actorKinds: string[];
  tiers?: string[];
  roles?: string[];
  permissions?: string[];
}

export interface PortalListResource {
  meta: ListPageMeta;
  path: string;
  navLabel: LocalizedText;
  icon?: string;
  permission?: string;
  view?: string;
  query?: string;
  columns?: string[];
}

export interface PortalFormResource {
  meta: FormPageMeta;
  path: string;
  navLabel?: LocalizedText;
  icon?: string;
  permission?: string;
  view?: string;
  query?: string;
  columns?: string[];
}

export interface B2bPortalPresetInput {
  siteId: string;
  workspaceId: string;
  generation?: number;
  defaultLocale?: "id" | "en";
  brand: { name: LocalizedText; logo?: string };
  basePath?: string;
  authRoute?: string;
  signInCommand: string;
  signOutCommand: string;
  audience?: PortalAudienceInput;
  navGroupLabel?: LocalizedText;
  dashboard: DashboardPageMeta;
  dashboardNavLabel?: LocalizedText;
  lists: PortalListResource[];
  forms?: PortalFormResource[];
  hostCapabilities: HostCapabilities;
  editor?: SiteManifestEditor;
  authorizedBindings?: SiteManifestAuthorizedBindings;
  privateColumns?: readonly string[];
  uiPolicy?: UiPolicy;
}

export interface B2bPortalPresetResult {
  manifest: SiteManifest;
  pages: Record<string, UIDLDocument>;
}

const DEFAULT_EDITOR: SiteManifestEditor = { nodeSchemaVersion: "1", controlledDocument: true, externalRevision: true };

function buildPortalPages(
  input: B2bPortalPresetInput,
  authRoute: string,
  dashboardRoute: string,
  shellMeta: ShellMeta,
  uiPolicy: UiPolicy,
): Record<string, UIDLDocument> {
  const shellOpts = { hostCapabilities: input.hostCapabilities, uiPolicy };
  const pages: Record<string, UIDLDocument> = {
    [authRoute]: compileAuthPage(
      { name: `${input.siteId}-sign-in`, mode: "sign-in", command: input.signInCommand, brand: input.brand, successRoute: dashboardRoute, route: authRoute },
      shellOpts,
    ),
    [dashboardRoute]: wrapInShell(
      { ...compileDashboardPage(input.dashboard, shellOpts), route: dashboardRoute },
      shellMeta,
      { ...shellOpts, currentRoute: dashboardRoute },
    ),
  };
  for (const item of input.lists) {
    const path = normalizeRoutePath(item.path);
    pages[path] = wrapInShell(
      { ...compileListPage(item.meta, shellOpts), route: path },
      shellMeta,
      { ...shellOpts, currentRoute: path },
    );
  }
  for (const item of input.forms ?? []) {
    const path = normalizeRoutePath(item.path);
    pages[path] = wrapInShell(
      { ...compileFormPage(item.meta, "new", shellOpts), route: path },
      shellMeta,
      { ...shellOpts, currentRoute: path },
    );
  }
  return pages;
}

/** Compiles a generic multi-page B2B portal `SiteManifest` and recipe-based starter documents. */
export function compileB2bPortalPreset(input: B2bPortalPresetInput): B2bPortalPresetResult {
  const authRoute = normalizeRoutePath(input.authRoute ?? "/sign-in");
  const dashboardRoute = normalizeRoutePath(input.basePath ?? "/portal");
  const portalAudience = toPortalAudience(input.audience);
  const baseProblems = validatePortalBaseInput(input, authRoute, dashboardRoute, portalAudience);
  if (baseProblems.length > 0) throw new Error(`compileB2bPortalPreset: ${baseProblems.join("; ")}`);

  const commands = [...new Set(input.hostCapabilities.commands)].sort();
  const { navGroups, shellItems } = buildPortalNavigation(input, dashboardRoute, portalAudience);
  const locale = input.defaultLocale ?? input.uiPolicy?.lang ?? "id";
  const manifest: SiteManifest = {
    manifestVersion: SITE_MANIFEST_VERSION,
    siteId: input.siteId,
    workspaceId: input.workspaceId,
    generation: input.generation ?? 1,
    defaultLocale: locale,
    routes: buildPortalManifestRoutes(input, authRoute, dashboardRoute, portalAudience),
    navigation: navGroups,
    hostCapabilities: { commands },
    editor: input.editor ?? DEFAULT_EDITOR,
  };
  const findings = collectSiteManifestFindings(manifest, {
    allowedCommands: input.hostCapabilities.commands,
    privateColumns: input.privateColumns,
    authorizedBindings: input.authorizedBindings,
  });
  if (findings.length > 0) {
    throw new Error(`compileB2bPortalPreset: ${findings.map((f) => `[${f.code}] ${f.pathSegments.join(".")}: ${f.message}`).join("; ")}`);
  }
  const uiPolicy: UiPolicy = { lang: locale, ...input.uiPolicy };
  const shellMeta: ShellMeta = {
    name: input.siteId,
    title: input.brand.name,
    logo: input.brand.logo,
    items: shellItems,
    signOutCommand: input.signOutCommand,
    signOutRoute: authRoute,
  };
  return { manifest, pages: buildPortalPages(input, authRoute, dashboardRoute, shellMeta, uiPolicy) };
}
