import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { UIDocumentRenderer } from "../../renderer/UIDocumentRenderer";
import { defaultLightTheme } from "../../theme/presets";
import type { UIDLDocument, UIDLNode } from "../../types";
import { validateUidlSemantic } from "../../validate/validateSemantic";
import { compileFormPage, compileListPage, wrapInShell, type FormPageMeta, type HostCapabilities, type ListPageMeta } from "../index.js";

const caps: HostCapabilities = { collections: ["parts"], commands: [] };

const meta: FormPageMeta = {
  name: "parts",
  label: { id: "Suku Cadang", en: "Parts" },
  titleField: "name",
  fields: [
    { key: "name", label: { id: "Nama", en: "Name" }, widget: "TextField", required: true, section: "main", help: { id: "Nama katalog", en: "Catalogue name" } },
    { key: "active", label: { id: "Aktif", en: "Active" }, widget: "Checkbox", section: "main" },
  ],
  sections: { main: { id: "Utama", en: "Main" } },
};

const listMeta: ListPageMeta = {
  name: "parts",
  label: meta.label,
  titleField: "name",
  fields: meta.fields,
  columns: [{ field: "name" }],
  defaultSort: { field: "name", dir: "asc" },
  emptyMessage: { id: "Tambahkan suku cadang", en: "Add a part" },
};

function find(node: UIDLNode, id: string): UIDLNode | undefined {
  if (node.id === id) return node;
  return (node.children ?? []).map((child) => find(child, id)).find(Boolean);
}

const english = { hostCapabilities: caps, uiPolicy: { lang: "en" as const } };

describe("generated form layout", () => {
  it("heads a group, explains a field and puts a checkbox before its label", () => {
    const document = compileFormPage(meta, "new", english);
    expect(validateUidlSemantic(document).issues).toEqual([]);
    render(<UIDocumentRenderer document={document} />);

    expect(screen.getByRole("heading", { level: 2, name: "Main" })).toBeInTheDocument();
    const name = screen.getByRole("textbox", { name: /Name/ });
    expect(name).toHaveAccessibleDescription("Catalogue name");
    expect(name).toHaveAttribute("aria-required", "true");
    expect(screen.getByRole("checkbox", { name: "Active" })).toBeInTheDocument();
    expect(find(document.root, "row-active-label")).toBeUndefined();
  });

  it("widens the card on request", () => {
    const document = compileFormPage(meta, "new", { ...english, maxWidth: "lg" });
    expect(find(document.root, "form-shell")?.props?.className).toBe("uidl-form-card uidl-form-card-lg");
  });
});

describe("generated list", () => {
  it("has no row numbers, says what to do when empty and sorts only allowed fields", () => {
    const plain = find(compileListPage(listMeta, english).root, "list-parts-table")!;
    expect(plain.props).toMatchObject({ showIndex: false, emptyMessage: "Add a part" });
    expect(plain.events).not.toHaveProperty("onSortChange");

    const sorting = compileListPage(listMeta, {
      ...english,
      hostCapabilities: { ...caps, queries: [{ collection: "parts", sortableFields: ["name"] }] },
    });
    expect(validateUidlSemantic(sorting).issues).toEqual([]);
    const table = find(sorting.root, "list-parts-table")!;
    expect(table.events).toHaveProperty("onSortChange");
    expect(table.props?.columns).toMatchObject([{ key: "name", sortable: true }]);
  });
});

describe("shell navigation", () => {
  const shell = {
    name: "app",
    title: { id: "Aplikasi", en: "App" },
    items: [
      { id: "home", label: { id: "Beranda", en: "Home" }, route: "/" },
      { id: "parts", label: { id: "Suku Cadang", en: "Parts" }, route: "/parts", group: { id: "Stok", en: "Stock" }, permission: "stock" },
    ],
    actions: [{ id: "language", type: "Button", props: { label: "ID" } }],
  };

  it("groups entries under a heading, gated with its entries, and shows the extra actions", () => {
    const page = compileListPage(listMeta, english);
    const wrapped = wrapInShell(page, shell, { ...english, currentRoute: "/parts" });
    expect(validateUidlSemantic(wrapped).issues).toEqual([]);

    const group = find(wrapped.root, "shell-app-nav-group-0")!;
    expect(group.props).toMatchObject({ role: "group", "aria-label": "Stock" });
    expect(group.visibility?.condition).toEqual({ path: "session.permissions.stock" });
    expect(find(group, "shell-app-nav-parts")?.props).toMatchObject({ "aria-current": "page" });
    expect(find(wrapped.root, "language")).toBeDefined();
    // The list has its own page heading, so the top bar does not repeat the name.
    expect(find(wrapped.root, "shell-app-page-title")).toBeUndefined();
    expect(find(wrapped.root, "shell-app-navbar")).not.toHaveProperty("visibility");
  });

  it("leaves out a top bar that would hold only the name of a user nobody signed in as", () => {
    const bare = { ...shell, actions: undefined };
    const wrapped = wrapInShell(compileListPage(listMeta, english), bare, { ...english, currentRoute: "/parts" });
    expect(validateUidlSemantic(wrapped).issues).toEqual([]);
    expect(find(wrapped.root, "shell-app-navbar")?.visibility).toEqual({ condition: { path: "session.user.name" } });
  });

  it("names a page without a heading once, as its level-1 heading", () => {
    const page: UIDLDocument = { version: "1.0.0", id: "home", name: "Home", root: { id: "page", type: "Column", children: [] } };
    render(<UIDocumentRenderer document={wrapInShell(page, shell, { ...english })} />);
    expect(screen.getByRole("navigation", { name: "App" })).toHaveAttribute("data-node-id", "shell-app-navbar");
    expect(screen.getAllByRole("heading", { level: 1 }).map((node) => node.textContent)).toEqual(["Home"]);
  });

  it("puts the user area at the end of the menu, and then no bar above a page with a heading", () => {
    const meta = { ...shell, userArea: "menu" as const, signOutCommand: "sign-out" };
    const options = { ...english, hostCapabilities: { ...caps, commands: ["sign-out"] } };
    const wrapped = wrapInShell(compileListPage(listMeta, english), meta, options);
    expect(validateUidlSemantic(wrapped).issues).toEqual([]);
    expect(find(wrapped.root, "shell-app-navbar")).toBeUndefined();
    const [area] = find(wrapped.root, "shell-app-sidebar")!.children!.slice(-1);
    expect(area?.children?.map((node) => node.id)).toEqual(["shell-app-user", "language", "shell-app-sign-out"]);

    const page: UIDLDocument = { version: "1.0.0", id: "home", name: "Home", root: { id: "page", type: "Column", children: [] } };
    const bar = find(wrapInShell(page, meta, options).root, "shell-app-navbar");
    expect(bar?.children?.map((node) => node.id)).toEqual(["shell-app-page-title"]);
  });

  it("puts every page on the page surface", () => {
    const wrapped = wrapInShell(compileListPage(listMeta, english), shell, { ...english });
    const { container } = render(<UIDocumentRenderer document={wrapped} theme={defaultLightTheme} />);
    expect(container.querySelector<HTMLElement>('[data-node-id="shell-app-main"]')?.style.backgroundColor).toBe("var(--color-surface)");
  });
});
