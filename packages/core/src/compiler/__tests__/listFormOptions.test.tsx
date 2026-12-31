import { describe, expect, it } from "vitest";
import { compileFormPage } from "../form.js";
import { compileListPage } from "../list.js";
import { DocumentSchema } from "../../schemas/document.js";
import { resolveQueryDescriptor } from "../../state/dataSources.js";
import type { UIDLNode } from "../../types";
import type { FormPageMeta, HostCapabilities, ListPageMeta } from "../types.js";

const host: HostCapabilities = { collections: ["Invoice"], commands: [] };
const text = (value: string) => ({ id: value, en: value });

const fields: ListPageMeta["fields"] = [
  { key: "code", label: text("Code"), widget: "TextField", inputType: "email", inputMode: "email", width: "short" },
  { key: "status", label: text("Status"), widget: "Select", options: [{ value: "draft", label: "Draft" }] },
];

const list: ListPageMeta = {
  name: "Invoice",
  label: text("Invoice"),
  titleField: "code",
  fields,
  columns: [{ field: "code" }, { field: "status" }],
  filters: [{ field: "status", widget: "Select" }],
  defaultSort: { field: "code", dir: "asc" },
  statusField: "status",
  statusColors: { draft: "orange" },
  createLabel: text("New invoice"),
};

const form: FormPageMeta = {
  name: "Invoice",
  label: text("Invoice"),
  titleField: "code",
  fields,
  states: {
    field: "status",
    values: ["draft", "void"],
    initial: "draft",
    transitions: [
      { name: "submit", label: text("Submit"), from: ["draft"], to: "draft" },
      { name: "void", label: text("Void"), from: ["draft"], to: "void", danger: true, confirm: text("Void it?") },
    ],
  },
};

function find(node: UIDLNode, id: string): UIDLNode | undefined {
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return undefined;
}

describe("list recipe options", () => {
  const document = compileListPage(list, { hostCapabilities: host, uiPolicy: { lang: "en" } });

  it("leaves an unchosen filter out of the query, and keeps a chosen one", () => {
    const source = document.dataSources!.rows as Parameters<typeof resolveQueryDescriptor>[0];
    expect(resolveQueryDescriptor(source, { state: { filter_status: "" } }).filters).toBeUndefined();
    expect(resolveQueryDescriptor(source, { state: { filter_status: "draft" } }).filters).toEqual([
      { field: "status", op: "eq", value: "draft" },
    ]);
  });

  it("labels the create button and the values of a column", () => {
    expect(find(document.root, "create-new-btn")?.props?.label).toBe("New invoice");
    const json = JSON.stringify(document);
    expect(json).toContain('"valueLabels":{"draft":"Draft"}');
    expect(json).toContain('"statusColors":{"draft":"orange"}');
    expect(DocumentSchema.safeParse(document).success).toBe(true);
  });
});

describe("form recipe options", () => {
  const document = compileFormPage(form, "1", { hostCapabilities: host, uiPolicy: { lang: "en" } });

  it("puts a destructive transition first and asks before it runs", () => {
    const toolbar = find(document.root, "form-header-actions")!;
    expect(toolbar.children?.map((node) => node.id)).toEqual(["transition-void", "transition-submit"]);
    const button = find(document.root, "transition-void")!;
    expect(button.props).toMatchObject({ variant: "danger", confirm: { title: "Void", content: "Void it?" } });
    expect(JSON.stringify(button.events)).toContain('"operation":"transition"');
    expect(DocumentSchema.safeParse(document).success).toBe(true);
  });

  it("passes the input kind, keyboard and width of a text field", () => {
    const json = JSON.stringify(document);
    expect(json).toContain('"valueType":"email","inputMode":"email","className":"uidl-input-short"');
  });
});
