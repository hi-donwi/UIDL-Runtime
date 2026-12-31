import type { UIDLDocument } from "../types";
import { compileCommandSettingsPage } from "./commandPage.js";
import { compileDashboardPage } from "./dashboard.js";
import { assertUniquePresetRoutes, compileHostCommandButton, resolvePresetRoute } from "./hostAction.js";
import { compileListPage } from "./list.js";
import { validateHostCapabilities, type DashboardPageMeta, type HostCapabilities, type ListPageMeta, type LocalizedText, type RoutePolicy, type SettingsPageMeta, type UiPolicy } from "./types.js";

export interface MemberHostAction {
  id: string;
  label: LocalizedText;
  command: string;
}

export interface MemberPresetBaseInput {
  overview: DashboardPageMeta;
  content?: ListPageMeta;
  actions?: readonly MemberHostAction[];
  routes?: { overview?: string; content?: string; profile?: string };
  hostCapabilities: HostCapabilities;
  uiPolicy?: UiPolicy;
  routePolicy?: RoutePolicy;
}

export type MemberPresetInput = MemberPresetBaseInput & (
  | { profile: SettingsPageMeta; profileSaveCommand: string; profileSaveLabel?: LocalizedText }
  | { profile?: undefined; profileSaveCommand?: undefined; profileSaveLabel?: undefined }
);

export interface MemberPresetResult {
  pages: Record<string, UIDLDocument>;
}

const DEFAULT_PROFILE_LABEL: LocalizedText = { id: "Simpan profil", en: "Save profile" };

/** Composes member overview, authorized content, and optional profile settings pages. */
export function compileMemberPreset(input: MemberPresetInput): MemberPresetResult {
  const overviewRoute = resolvePresetRoute(input.routes?.overview, "/member", "member overview route");
  const pages: Record<string, UIDLDocument> = {};
  const lang = input.uiPolicy?.lang ?? "id";
  const actions = (input.actions ?? []).map((action) =>
    compileHostCommandButton({ ...action, lang, hostCapabilities: input.hostCapabilities }),
  );
  const routes = [overviewRoute];
  if (input.content) routes.push(resolvePresetRoute(input.routes?.content, "/member/content", "member content route"));
  if (input.profile) routes.push(resolvePresetRoute(input.routes?.profile, "/member/profile", "member profile route"));
  assertUniquePresetRoutes(routes);
  const capabilityIssues = validateHostCapabilities({
    recipe: "dashboard",
    meta: input.overview,
    hostCapabilities: input.hostCapabilities,
  });
  if (capabilityIssues.length > 0) {
    throw new Error(`compileMemberPreset: hostCapabilities rejected: ${capabilityIssues.map((issue) => issue.message).join("; ")}`);
  }
  pages[overviewRoute] = {
    ...compileDashboardPage(input.overview, {
      hostCapabilities: input.hostCapabilities,
      uiPolicy: input.uiPolicy,
      routePolicy: input.routePolicy,
      extraHeaderActions: actions,
    }),
    route: overviewRoute,
  };
  addOverviewHeading(pages[overviewRoute], input.overview, lang, actions.length > 0);
  addContentPage(input, pages);
  addProfilePage(input, pages);
  return { pages };
}

function addContentPage(input: MemberPresetInput, pages: Record<string, UIDLDocument>): void {
  if (!input.content) return;
  const route = resolvePresetRoute(input.routes?.content, "/member/content", "member content route");
  const page = compileListPage(input.content, {
    hostCapabilities: input.hostCapabilities,
    uiPolicy: input.uiPolicy,
    routePolicy: input.routePolicy,
    createNewActions: [],
  });
  pages[route] = { ...page, route };
}

function addProfilePage(input: MemberPresetInput, pages: Record<string, UIDLDocument>): void {
  if (!input.profile) return;
  const route = resolvePresetRoute(input.routes?.profile, "/member/profile", "member profile route");
  const page = compileCommandSettingsPage({
    meta: input.profile,
    commandName: input.profileSaveCommand,
    submitLabel: input.profileSaveLabel ?? DEFAULT_PROFILE_LABEL,
    options: { hostCapabilities: input.hostCapabilities, uiPolicy: input.uiPolicy },
  });
  pages[route] = { ...page, route };
}

function addOverviewHeading(
  document: UIDLDocument,
  meta: DashboardPageMeta,
  lang: "id" | "en",
  headerAlreadyIncludesTitle: boolean,
): void {
  if (headerAlreadyIncludesTitle) return;
  document.root.children = [
    { id: "member-overview-title", type: "Text", props: { value: meta.label[lang] ?? meta.name, heading: 1 } },
    ...(document.root.children ?? []),
  ];
}
