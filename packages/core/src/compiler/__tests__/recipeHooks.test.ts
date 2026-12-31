import { describe, expect, it } from "vitest";
import { compileFormPage } from "../form.js";
import { compileListPage } from "../list.js";
import { wrapInShell } from "../shell.js";
import type { ListPageMeta } from "../types.js";
import type { UIDLNode } from "../../types/index.js";

const hostCapabilities = { collections: ["orders"], commands: [] };
const meta: ListPageMeta = {
  name: "orders",
  label: { id: "Pesanan", en: "Order" },
  titleField: "number",
  fields: [
    { key: "number", label: { id: "Nomor", en: "Number" }, widget: "TextField" },
    { key: "total", label: { id: "Total", en: "Total" }, widget: "Currency" },
  ],
  columns: [{ field: "number" }, { field: "total" }],
  filters: [{ field: "number", widget: "TextField" }],
  defaultSort: { field: "number", dir: "asc" },
};
const nodes = (node: UIDLNode): UIDLNode[] => [node, ...(node.children ?? []).flatMap(nodes)];
const classNames = (node: UIDLNode) => nodes(node).map((each) => String(each.props?.className ?? "")).join(" ");

describe("class hooks of the page composition stylesheet", () => {
  it("marks the list page, its pager and the shell around it", () => {
    const list = compileListPage(meta, { hostCapabilities });
    const shell = wrapInShell(list, { name: "ops", title: { id: "Konsol", en: "Console" }, items: [{ id: "orders", label: { id: "Pesanan", en: "Orders" }, route: "/orders" }] }, { hostCapabilities });
    const written = classNames(shell.root);
    for (const hook of ["uidl-shell", "uidl-shell-main", "uidl-shell-sidebar", "uidl-list-page", "uidl-list-pager"]) {
      expect(written.split(" ")).toContain(hook);
    }
  });

  it("marks a form's header and actions", () => {
    const written = classNames(compileFormPage(meta, "new", { hostCapabilities }).root);
    expect(written).toContain("uidl-form-header");
    expect(written).toContain("uidl-form-actions");
  });

  it("shows 0 as the placeholder of an empty amount", () => {
    const form = compileFormPage(meta, "new", { hostCapabilities });
    expect(nodes(form.root).some((node) => node.props?.placeholder === "0")).toBe(true);
  });

  it("takes the search placeholder the page declares", () => {
    const list = compileListPage({ ...meta, searchPlaceholder: { id: "Cari nomor", en: "Search number" } }, { hostCapabilities, uiPolicy: { lang: "en" } });
    expect(nodes(list.root).some((node) => node.props?.placeholder === "Search number")).toBe(true);
  });
});
