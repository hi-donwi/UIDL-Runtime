/**
 * Public application shell — a sidebar of navigation and a top bar around any page.
 *
 * `wrapInShell` takes a document a recipe already produced and puts its root inside the
 * shell, keeping the page's id, route, state, and data sources. It composes; it does not
 * compile a page of its own, so every recipe gets the same shell without knowing about it.
 *
 * Permission gating here is cosmetic, as everywhere in UIDL: an item whose `permission` the
 * session lacks is hidden, and the host still refuses the request behind it.
 */

import type { UIDLDocument, UIDLNode } from "../types";
import type { Language } from "../utils/i18n";
import { sidebarNode } from "./shellNav.js";
import type { HostCapabilities, LocalizedText, UiPolicy } from "./types.js";

export interface ShellNavItem {
  id: string;
  label: LocalizedText;
  route: string;
  /** An icon name from the runtime's icon set. */
  icon?: string;
  /** Shown only when `session.permissions.<permission>` is truthy. */
  permission?: string;
  /** Entries with the same group sit together under it as a heading. */
  group?: LocalizedText;
}

export interface ShellMeta {
  name: string;
  title: LocalizedText;
  logo?: string;
  items: ShellNavItem[];
  /** Where the signed-in user's name is read from; defaults to `session.user.name`. */
  userPath?: string;
  /** A host command that signs the user out. Must be in `hostCapabilities.commands`. */
  signOutCommand?: string;
  /** Where to go once sign-out succeeds. */
  signOutRoute?: string;
  /** Put the entries behind a menu button below `md`. On unless `false`. */
  collapsible?: boolean;
  /** Extra nodes beside the user's name and sign-out, such as a language switch. */
  actions?: UIDLNode[];
  /**
   * Where the user's name, `actions` and sign-out stand: in the top bar (the default), or at the
   * end of the menu. In the menu, a page with a heading of its own has no top bar.
   */
  userArea?: "bar" | "menu";
}

export interface WrapInShellOptions {
  hostCapabilities: HostCapabilities;
  uiPolicy?: UiPolicy;
  /**
   * The route this page is served at, to mark its navigation item. Defaults to the page's own
   * `route`; recipe output usually has none, because the host owns its routing table.
   */
  currentRoute?: string;
}

const BORDER_COLOR = "{primitives.color.border}";
const TEXT_SECONDARY = "{primitives.color.text-secondary}";
/** The page's own surface, so a list and a form stand on the same ground whatever the host's is. */
const PAGE_SURFACE = "{primitives.color.surface}";
const DEFAULT_USER_PATH = "session.user.name";

export function wrapInShell(page: UIDLDocument, meta: ShellMeta, options: WrapInShellOptions): UIDLDocument {
  if (meta.signOutCommand && !options.hostCapabilities.commands.includes(meta.signOutCommand)) {
    throw new Error(
      `wrapInShell: hostCapabilities rejected: meta.signOutCommand: command "${meta.signOutCommand}" is not in hostCapabilities.commands`,
    );
  }
  const duplicate = findDuplicate(meta.items.map((item) => item.id));
  if (duplicate) throw new Error(`wrapInShell: navigation item id "${duplicate}" is used twice`);

  const lang: Language = options.uiPolicy?.lang ?? "id";
  const say = (value: LocalizedText) => value[lang] ?? value.en;
  const prefix = `shell-${meta.name}`;

  const title = hasPageHeading(page.root) ? undefined : page.name ?? say(meta.title);
  const users = userNodes(meta, prefix, lang);
  const inMenu = meta.userArea === "menu";
  const sidebar = sidebarNode(meta, { prefix, say, current: options.currentRoute ?? page.route }, inMenu ? [menuUserArea(prefix, users)] : []);
  const bar = navbarNode(prefix, title, inMenu ? [] : users);
  // Only the user's name is left in it: without one, an empty band with a rule would remain.
  if (title === undefined && users.length === 1) bar.visibility = { condition: { path: meta.userPath ?? DEFAULT_USER_PATH } };
  const bars = inMenu && title === undefined ? [] : [bar];

  const shellIds = new Set(collectIds([sidebar, ...bars]));
  shellIds.add(`${prefix}-root`).add(`${prefix}-main`);
  const clash = collectIds([page.root]).find((id) => shellIds.has(id));
  if (clash) throw new Error(`wrapInShell: page node id "${clash}" is also a shell node id`);

  return {
    ...page,
    root: {
      id: `${prefix}-root`,
      type: "Row",
      style: { display: "flex", flexDirection: { base: "column", md: "row" }, minHeight: "min-h-screen", width: "w-full" },
      children: [
        sidebar,
        {
          id: `${prefix}-main`,
          type: "Column",
          style: { width: "w-full", minWidth: "min-w-0", background: PAGE_SURFACE },
          children: [...bars, page.root],
        },
      ],
    },
  };
}

/** The signed-in user's name, the shell's own actions and sign-out. */
function userNodes(meta: ShellMeta, prefix: string, lang: Language): UIDLNode[] {
  const name: UIDLNode = {
    id: `${prefix}-user`,
    type: "Text",
    props: { value: { $expr: { path: meta.userPath ?? DEFAULT_USER_PATH } } },
    style: { color: TEXT_SECONDARY },
  };
  if (!meta.signOutCommand) return [name, ...(meta.actions ?? [])];
  const onSuccess = meta.signOutRoute ? { onSuccess: { navigate: { route: meta.signOutRoute } } } : {};
  const signOut: UIDLNode = {
    id: `${prefix}-sign-out`,
    type: "Button",
    props: { label: lang === "id" ? "Keluar" : "Sign out", variant: "secondary" },
    events: { onClick: [{ command: { name: meta.signOutCommand, ...onSuccess } }] },
  };
  return [name, ...(meta.actions ?? []), signOut];
}

const menuUserArea = (prefix: string, children: UIDLNode[]): UIDLNode => ({
  id: `${prefix}-user-area`,
  type: "Column",
  style: { display: "flex", flexDirection: "column", alignItems: "start", gap: "gap-2", marginTop: "mt-3", padding: "pt-3", borderWidth: "border-t", borderColor: BORDER_COLOR },
  children,
});

/** The top bar. It holds the page's level-1 heading, unless the page has one of its own. */
function navbarNode(prefix: string, title: string | undefined, userNodes: UIDLNode[]): UIDLNode {
  const pageTitle: UIDLNode[] = title === undefined
    ? []
    : [{ id: `${prefix}-page-title`, type: "Text", props: { value: title, heading: 1 }, style: { fontSize: "text-xl", fontWeight: 600 } }];
  return {
    id: `${prefix}-navbar`,
    type: "Navbar",
    style: { justifyContent: title === undefined ? "end" : "space-between", alignItems: "center", padding: "px-4 py-2", minHeight: "min-h-row-large", borderWidth: "border-b", borderColor: BORDER_COLOR },
    children: userNodes.length === 0 ? pageTitle : [
      ...pageTitle,
      { id: `${prefix}-user-area`, type: "Row", style: { alignItems: "center", gap: "gap-2" }, children: userNodes },
    ],
  };
}

function hasPageHeading(node: UIDLNode): boolean {
  if (node.type === "Text" && String(node.props?.heading) === "1") return true;
  return (node.children ?? []).some(hasPageHeading);
}

function collectIds(nodes: UIDLNode[]): string[] {
  const ids: string[] = [];
  const walk = (node: UIDLNode) => {
    ids.push(node.id);
    for (const child of node.children ?? []) walk(child);
    for (const slot of Object.values(node.slots ?? {})) for (const child of slot) walk(child);
  };
  nodes.forEach(walk);
  return ids;
}

function findDuplicate(values: string[]): string | undefined {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) return value;
    seen.add(value);
  }
  return undefined;
}
