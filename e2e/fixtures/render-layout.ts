import { act, createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
// @ts-expect-error jsdom ships no types, and one fixture is no reason for a further dependency.
import { JSDOM } from "jsdom";
import { Dialog } from "../../packages/core/src/components/Dialog";
import { PageBar, Snackbar } from "../../packages/core/src/components/primitives";
import { compileFormPage, compileListPage, createAdminForm, createAdminHeader, createAdminSection, wrapInShell } from "../../packages/core/src/compiler";
import { renderUIDocument } from "../../packages/core/src/renderer/renderDocument";
import { meridianLightTheme, meridianDarkTheme } from "../../packages/core/src/theme/meridianPreset";
import { defaultLightTheme } from "../../packages/core/src/theme/presets";
import { buildDeliveryNotePrintDocument } from "../../packages/templates/src/meridian/printFormats";
import { PRINT_FORMATS } from "../../packages/templates/src/meridian/__tests__/printRecords";
import type { Theme, UIDLDocument } from "../../packages/core/src/types";

const pagination = renderToStaticMarkup(createElement("div", { className: "meridian-ui" },
  createElement(PageBar, { total: 120, page: 2, pageSize: 20 })));
const toast = renderToStaticMarkup(createElement("div", { className: "meridian-ui" },
  createElement(Snackbar, { message: "Check the fields again.", tone: "error" })));
function admin(theme: Theme): string {
  const document: UIDLDocument = {
    version: "1.0", id: "settings", name: "Settings",
    root: { id: "page", type: "Container", children: [
      createAdminHeader({ id: "header", title: "Workspace configuration and administration",
        description: "Update the configuration for your monitoring workspace.",
        actions: [{ id: "activate", type: "Button", props: { label: "Activate workspace" } }] }),
      createAdminForm({ id: "form", children: [
        createAdminSection({ id: "identity", title: "Identity", description: "Basic workspace details.", children: [
          { id: "name", type: "TextField", props: { label: "Name", readOnly: true, value: "Example workspace" } },
          { id: "email", type: "TextField", props: { label: "Owner email", readOnly: true, value: "owner@example.test" } },
        ] }),
        createAdminSection({ id: "settings", title: "Settings", description: "Choose how this workspace operates.", children: [
          { id: "timezone", type: "TextField", props: { label: "Timezone", readOnly: true, value: "UTC" } },
        ] }),
      ], actions: [
        { id: "save", type: "Button", props: { label: "Save configuration", variant: "primary" } },
        { id: "reload", type: "Button", props: { label: "Reload configuration", variant: "secondary" } },
      ] }),
    ] },
  };
  return renderToStaticMarkup(createElement("main", { className: theme.mode === "dark" ? "meridian-ui dark" : "meridian-ui",
    style: { padding: "16px", background: theme.primitives.color.background, minHeight: "100vh" } },
    renderUIDocument(document, { theme })));
}
// Two signature blocks side by side: a Row stretches its Columns to one height, and a Spacer that
// reserves room to sign must keep that room.
function signatures(): string {
  const block = (id: string) => ({
    id, type: "Column", style: { alignItems: "center", gap: "gap-1" }, children: [
      { id: `${id}-label`, type: "Text", props: { value: "Signed by" } },
      { id: `${id}-space`, type: "Spacer", style: { height: "h-14" } },
      { id: `${id}-name`, type: "Text", props: { value: "A. Signer" } },
    ],
  });
  const document: UIDLDocument = {
    version: "1.0.0", id: "signatures", name: "Signatures",
    root: { id: "signs", type: "Row", style: { justifyContent: "space-between" }, children: [block("maker"), block("checker")] },
  };
  return renderToStaticMarkup(createElement("main", null, renderUIDocument(document, { theme: meridianLightTheme })));
}
// A print format as the reference app ships it: its address blocks and its signatures sit in grids.
function deliveryNote(): string {
  const document = buildDeliveryNotePrintDocument("DN-2027-00001")!;
  return renderToStaticMarkup(createElement("main", null,
    renderUIDocument(document, { theme: meridianLightTheme, dataSources: document.dataSources })));
}
// Every print format of the reference app, for what only a browser can say about its colours.
function prints(theme: Theme): string {
  return renderToStaticMarkup(createElement("main", null, ...PRINT_FORMATS.map(([name, build, id]) => {
    const document = build(id)!;
    return createElement("section", { key: name, "data-format": name }, renderUIDocument(document, { theme, dataSources: document.dataSources }));
  })));
}
// A form inside the application shell, as `compileFormPage` and `wrapInShell` build them.
function shell(theme?: Theme): string {
  const hostCapabilities = { collections: ["employees"], commands: [] };
  const page = compileFormPage(
    { name: "employees", label: { id: "Karyawan", en: "Employee" }, titleField: "name",
      fields: [{ key: "name", label: { id: "Nama", en: "Name" }, widget: "TextField" }] },
    "new", { hostCapabilities });
  const document = wrapInShell(page,
    { name: "hr", title: { id: "Konsol", en: "Console" },
      items: [{ id: "employees", label: { id: "Karyawan", en: "Employees" }, route: "/employees" }] },
    { hostCapabilities });
  return renderToStaticMarkup(renderUIDocument(document, { theme }) as ReturnType<typeof createElement>);
}
// A list with its filter panel open above the table.
function list(): string {
  const document = compileListPage(
    { name: "orders", label: { id: "Pesanan", en: "Order" }, titleField: "number",
      fields: ["number", "customer"].map(key => ({ key, label: { id: key, en: key }, widget: "TextField" as const })),
      columns: [{ field: "number" }, { field: "customer" }],
      filters: [{ field: "customer", widget: "TextField" as const }], defaultSort: { field: "number", dir: "asc" } },
    { hostCapabilities: { collections: ["orders"], commands: [] } });
  document.state = { ...document.state, filterOpen: true };
  return renderToStaticMarkup(renderUIDocument(document, { theme: meridianLightTheme }) as ReturnType<typeof createElement>);
}
// A shell with more destinations than the window holds, around a list with one page of rows.
function console_(): string {
  const hostCapabilities = { collections: ["orders"], commands: [] };
  const page = compileListPage(
    { name: "orders", label: { id: "Pesanan", en: "Order" }, titleField: "number",
      fields: ["number", "customer", "city"].map(key => ({ key, label: { id: key, en: key }, widget: "TextField" as const })),
      columns: [{ field: "number" }, { field: "customer" }, { field: "city" }], defaultSort: { field: "number", dir: "asc" } },
    { hostCapabilities });
  const items = Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, label: { id: `Menu ${i}`, en: `Item ${i}` }, route: `/n${i}` }));
  const document = wrapInShell(page, { name: "ops", title: { id: "Konsol", en: "Console" }, items, userArea: "menu",
    actions: [{ id: "language", type: "Button", props: { label: "English" } }] }, { hostCapabilities, currentRoute: "/n20" });
  const rows = [{ id: "1", number: "SO-1", customer: "A", city: "B" }, { id: "2", number: "SO-2", customer: "", city: "C" }];
  document.state = { ...document.state, $data: { rows: { status: "success", total: rows.length } } };
  return renderToStaticMarkup(renderUIDocument(document, { dataSources: { ...document.dataSources, rows } }) as ReturnType<typeof createElement>);
}
// A badge as the direct child of a Column, which stretches its children.
function badge(): string {
  const document: UIDLDocument = { version: "1.0", id: "badge", name: "Badge",
    root: { id: "column", type: "Column", children: [{ id: "state", type: "Badge", props: { label: "Waiting" } }] } };
  return renderToStaticMarkup(renderUIDocument(document) as ReturnType<typeof createElement>);
}
// An open dialog. It mounts in an effect, so it needs a DOM and not the static renderer.
async function dialog(content: string): Promise<string> {
  const { window } = new JSDOM("<div id=root></div>");
  Object.assign(window, { matchMedia: () => ({ matches: true }) });
  Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const host = window.document.getElementById("root")!;
  const { createRoot } = await import("react-dom/client");
  await act(async () => createRoot(host).render(createElement(Dialog, { open: true, title: "Reject the request?", content })));
  return host.innerHTML;
}
// The landing page that the templates package ships as JSON.
function landing(): string {
  const document = JSON.parse(readFileSync("packages/templates/src/documents/website-landing.json", "utf8")) as UIDLDocument;
  return renderToStaticMarkup(renderUIDocument(document, { theme: defaultLightTheme, dataSources: document.dataSources }) as ReturnType<typeof createElement>);
}
const projectedPath = process.env.UIDL_LAYOUT_DOCUMENT;
const projectedDocument = projectedPath ? JSON.parse(readFileSync(projectedPath, "utf8")) as UIDLDocument : undefined;
// Static geometry only: asynchronous query/adapter behavior has separate integration coverage.
if (projectedDocument) delete projectedDocument.dataSources;
const projected = projectedPath ? renderToStaticMarkup(createElement("main", { className: "meridian-ui", style: { padding: "16px" } },
  renderUIDocument(projectedDocument!, { theme: meridianLightTheme }))) : undefined;
const pages = { pagination, toast, light: admin(meridianLightTheme), dark: admin(meridianDarkTheme), signatures: signatures(), deliveryNote: deliveryNote(), prints: { light: prints(meridianLightTheme), dark: prints(meridianDarkTheme) }, shell: shell(meridianLightTheme), shellUnthemed: shell(), landing: landing(), list: list(), console: console_(), badge: badge(), projected };
// Last, because the dialogs put a DOM in the globals, and the pages above are rendered without one.
void (async () => {
  const dialogs = { short: await dialog("This cannot be undone."), long: await dialog("A long explanation. ".repeat(200)) };
  process.stdout.write(JSON.stringify({ ...pages, dialogs }));
})();
