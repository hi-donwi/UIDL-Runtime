/* The navigation of the application shell: entries, groups with headings and the sidebar. */
import type { UIDLNode } from "../types";
import type { LocalizedText } from "./types.js";
import type { ShellMeta, ShellNavItem } from "./shell.js";

const BORDER_COLOR = "{primitives.color.border}";

export interface NavContext {
  prefix: string;
  say: (value: LocalizedText) => string;
  /** The route of the page being wrapped, to mark its entry. */
  current?: string;
}

const permissionPath = (permission: string) => ({ path: `session.permissions.${permission}` });

function navButton(item: ShellNavItem, { prefix, say, current }: NavContext): UIDLNode {
  const active = current !== undefined && current === item.route;
  return {
    id: `${prefix}-nav-${item.id}`,
    type: "Button",
    props: {
      label: say(item.label),
      variant: active ? "primary" : "secondary",
      className: "uidl-nav-item",
      ...(item.icon ? { iconName: item.icon } : {}),
      ...(active ? { "aria-current": "page" } : {}),
    },
    style: { width: "w-full", justifyContent: "start" },
    events: { onClick: [{ navigate: { route: item.route } }] },
    ...(item.permission ? { visibility: { condition: permissionPath(item.permission) } } : {}),
  };
}

/** A group whose every entry needs a permission is hidden, heading and all, when none is granted. */
function groupVisibility(items: ShellNavItem[]): Pick<UIDLNode, "visibility"> {
  if (items.some((item) => !item.permission)) return {};
  const conditions = items.map((item) => permissionPath(item.permission as string) as Record<string, unknown>);
  return { visibility: { condition: conditions.reduce((all, one) => ({ or: [all, one] })) } };
}

function navGroup(name: string, items: ShellNavItem[], index: number, context: NavContext): UIDLNode {
  const id = `${context.prefix}-nav-group-${index}`;
  return {
    id,
    type: "Column",
    props: { className: "uidl-nav-group", role: "group", "aria-label": name },
    ...groupVisibility(items),
    children: [
      { id: `${id}-heading`, type: "Text", props: { value: name, className: "uidl-nav-heading" } },
      ...items.map((item) => navButton(item, context)),
    ],
  };
}

/** Entries without a group first, then each group in the order its first entry appears. */
export function navNodes(items: ShellNavItem[], context: NavContext): UIDLNode[] {
  const loose: ShellNavItem[] = [];
  const groups = new Map<string, ShellNavItem[]>();
  for (const item of items) {
    const name = item.group ? context.say(item.group) : "";
    if (!name) loose.push(item);
    else groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return [
    ...loose.map((item) => navButton(item, context)),
    ...[...groups].map(([name, grouped], index) => navGroup(name, grouped, index, context)),
  ];
}

/** `footer` follows the entries, behind the same menu button on a phone. */
export function sidebarNode(meta: ShellMeta, context: NavContext, footer: UIDLNode[] = []): UIDLNode {
  const { prefix, say } = context;
  const title = say(meta.title);
  const logo: UIDLNode[] = meta.logo
    ? [{ id: `${prefix}-logo`, type: "Image", props: { src: meta.logo, alt: title }, style: { height: "h-8" } }]
    : [];
  return {
    id: `${prefix}-sidebar`,
    type: "Sidebar",
    // From `md` up a column beside the page, which keeps its width while the main area gives
    // way; below `md` it lies across the top, its entries behind a menu button.
    props: { style: { flexShrink: 0 }, collapsible: meta.collapsible ?? true, brand: title, className: "uidl-shell-sidebar" },
    style: { display: "flex", flexDirection: "column", width: { base: "w-full", md: "w-64" }, height: "h-auto", padding: "p-4", gap: "gap-1", borderWidth: { md: "border-r" }, borderColor: BORDER_COLOR },
    children: [
      ...logo,
      { id: `${prefix}-title`, type: "Text", props: { value: title, heading: 2, className: "uidl-nav-title" }, style: { fontSize: "text-lg", fontWeight: 600, marginBottom: "mb-4" } },
      ...navNodes(meta.items, context),
      ...footer,
    ],
  };
}
