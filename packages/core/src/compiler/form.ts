/**
 * Public form/detail recipe — free of demo, company, and host-specific code.
 *
 * Extracted from `packages/templates/src/domain/generators/buildFormPage.ts`
 * but typed against public `FormPageMeta` / `HostCapabilities`.
 *
 * No demo dataset, company fixture, or host `ErpModuleSpec` imported.
 */

import type { UIDLDocument, UIDLNode } from "../types";
import type { Language } from "../utils/i18n";
import {
  MERIDIAN_FORM_FOOTER_STYLE,
  MERIDIAN_FORM_HEADER_STYLE,
  MERIDIAN_FORM_PAGE_FULL_STYLE,
  MERIDIAN_FORM_PAGE_STYLE,
  MERIDIAN_FORM_SHELL_STYLE,
  MERIDIAN_SECTION_HEADER_STYLE,
} from "../utils/formLayout";
import { buildFormControlNode, linkDoctypeOf } from "./formControls.js";
import { formErrorNode, formRow } from "./formRows.js";
import { transitionNodes } from "./stateActions.js";
import {
  validateHostCapabilities,
  type FormPageMeta,
  type HostCapabilities,
  type RoutePolicy,
  type UiPolicy,
} from "./types.js";

export interface CompileFormOptions {
  hostCapabilities: HostCapabilities;
  uiPolicy?: UiPolicy;
  routePolicy?: RoutePolicy;
  docId?: string;
  listRoute?: string;
  initialData?: Record<string, unknown>;
  initialVersion?: number;
  extraHeaderActions?: UIDLNode[];
  extraFormActions?: UIDLNode[];
  useFullWidth?: boolean;
  /** A readable width for the form card, wider than the default. Keeps the card with line tables. */
  maxWidth?: "md" | "lg" | "xl";
}

const BORDER_COLOR = "{primitives.color.border}";

function buildFormPayload(meta: FormPageMeta): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const field of meta.fields) {
    if (field.key === "id") continue;
    if (field.widget === "Table") continue;
    payload[field.key] = { $expr: { path: `state.${field.key}` } };
  }
  return payload;
}

function buttonNode(
  id: string,
  label: string,
  route: string,
  variant: "primary" | "secondary" = "secondary",
): UIDLNode {
  return {
    id,
    type: "Button",
    props: { label, variant },
    events: { onClick: [{ navigate: { route } }] },
  };
}

function buildSaveButton(
  meta: FormPageMeta,
  isNew: boolean,
  listRoute: string,
  lang: Language,
): UIDLNode {
  const btn = buttonNode("save-btn", lang === "id" ? "Simpan" : "Save", listRoute, "primary");
  btn.events = {
    onClick: [
      {
        mutate: {
          operation: isNew ? "create" : "update",
          collection: meta.name,
          ...(isNew ? {} : { id: { $expr: { path: "state.id" } } }),
          payload: buildFormPayload(meta),
          version: { $expr: { path: "state._meta.version" } },
          statusPath: "formStatus",
          resultPath: "savedRecord",
          errorPath: "formError",
          fieldErrorsPath: "formErrors",
          onSuccess: { navigate: { route: listRoute } },
        },
      },
    ],
  };
  btn.props = { ...btn.props, loading: { $expr: { "==": [{ path: "state.formStatus" }, { literal: "loading" }] } } };
  return btn;
}

function sectionHeader(id: string, title: string): UIDLNode {
  return {
    id,
    type: "Text",
    props: { value: title, heading: 2 },
    style: { ...MERIDIAN_SECTION_HEADER_STYLE },
  };
}

function pageHeader(title: string, actions: UIDLNode[]): UIDLNode {
  return {
    id: "form-header",
    type: "Navbar",
    props: { className: "uidl-form-header" },
    style: { ...MERIDIAN_FORM_HEADER_STYLE },
    children: [
      { id: "form-header-title", type: "Text", props: { value: title, heading: 1 }, style: { fontSize: "text-xl", fontWeight: 600 } },
      { id: "form-header-actions", type: "Toolbar", style: { display: "flex", gap: "gap-2" }, children: actions },
    ],
  };
}

function formPageWrapper(children: UIDLNode[], fullWidth = false): UIDLNode {
  return {
    id: "page",
    type: "Column",
    style: fullWidth ? { ...MERIDIAN_FORM_PAGE_FULL_STYLE } : { ...MERIDIAN_FORM_PAGE_STYLE },
    children,
  };
}

function formShell(children: UIDLNode[], maxWidth?: CompileFormOptions["maxWidth"]): UIDLNode {
  return {
    id: "form-shell",
    type: "Form",
    props: { className: maxWidth ? `uidl-form-card uidl-form-card-${maxWidth}` : "uidl-form-card" },
    style: { ...MERIDIAN_FORM_SHELL_STYLE, shadow: "{primitives.shadow.sm}" },
    children,
  };
}

export { nameControl } from "./formRows.js";

export function compileFormPage(
  meta: FormPageMeta,
  recordId: string,
  options: CompileFormOptions,
): UIDLDocument {
  const isNew = recordId === "new";
  const lang: Language = options.uiPolicy?.lang ?? "id";

  // Host gate
  const gateInput = { recipe: "form" as const, meta, hostCapabilities: options.hostCapabilities };
  const issues = validateHostCapabilities(gateInput);
  if (issues.length > 0) {
    throw new Error(`compileFormPage: hostCapabilities rejected: ${issues.map((i) => i.message).join("; ")}`);
  }

  const docId = options.docId ?? `form-${meta.name.toLowerCase()}-${recordId.toLowerCase()}`;
  const listBase = options.routePolicy?.listBase ?? "/app/list";
  const listRoute = options.listRoute ?? `${listBase}/${meta.name}`.replace("//", "/");

  const title = isNew
    ? lang === "id"
      ? `Buat ${meta.label.id}`
      : `New ${meta.label.en}`
    : `${meta.label[lang] ?? meta.name} (${recordId})`;

  const state: Record<string, unknown> = {
    id: isNew ? "" : recordId,
    formErrors: {},
    formError: "",
    formStatus: "idle",
    savedRecord: null,
    _meta: options.initialVersion !== undefined ? { version: options.initialVersion } : {},
  };

  for (const field of meta.fields) {
    if (field.key === "id") continue;
    if (field.widget === "Table") continue;
    if (options.initialData && field.key in options.initialData) {
      state[field.key] = options.initialData[field.key];
    } else if (field.default !== undefined) {
      state[field.key] = field.default;
    } else if (field.widget === "Checkbox" || field.widget === "Switch") {
      state[field.key] = false;
    } else if (field.widget === "Currency") {
      state[field.key] = 0;
    } else {
      state[field.key] = "";
    }
  }

  if (meta.states) {
    state[meta.states.field] = options.initialData?.[meta.states.field] ?? meta.states.initial;
  }

  // scoped lookup dataSources for Link fields
  const dataSources: Record<string, unknown> = {};
  for (const field of meta.fields) {
    const linkDoctype = field.widget === "Link" ? linkDoctypeOf(field) : undefined;
    if (linkDoctype) dataSources[`link_${field.key}`] = { $query: { collection: linkDoctype, page: { size: 50 } } };
  }

  // Group by section
  const sectionsMap = new Map<string, typeof meta.fields>();
  for (const field of meta.fields) {
    if (field.widget === "Table") continue;
    const sec = field.section ?? "";
    if (!sectionsMap.has(sec)) sectionsMap.set(sec, []);
    sectionsMap.get(sec)!.push(field);
  }

  const formContentNodes: UIDLNode[] = [];
  for (const [sectionName, sectionFields] of sectionsMap.entries()) {
    if (sectionName.trim()) {
      const heading = meta.sections?.[sectionName]?.[lang] ?? sectionName;
      formContentNodes.push(sectionHeader(`section-${sectionName.toLowerCase().replace(/\s+/g, "-")}`, heading));
    }
    for (const field of sectionFields) {
      const fieldLabel = `${field.label[lang] ?? field.key}${field.required ? " *" : ""}`;
      const control = buildFormControlNode(field, lang, meta);
      formContentNodes.push(formRow(`row-${field.key}`, fieldLabel, control));
    }
  }

  const childTableNodes: UIDLNode[] = [];
  const hasChildTables = Boolean(meta.childTables && meta.childTables.length > 0);
  if (hasChildTables) {
    for (const childTable of meta.childTables ?? []) {
      const childField = meta.fields.find((f) => f.key === childTable.field);
      const childLabel = childField?.label[lang] ?? childTable.field;
      childTableNodes.push({
        id: `child-table-${childTable.field}`,
        type: "DataTable",
        props: { title: childLabel, dataSource: childTable.field, paginate: false, showIndex: false },
        style: { width: "w-full", borderWidth: "border-b", borderColor: BORDER_COLOR },
      });
    }
  }

  const transitionButtons = !isNew && meta.states ? transitionNodes(meta, lang) : [];

  const headerActions: UIDLNode[] = [
    ...(options.extraHeaderActions ?? []),
    ...transitionButtons,
  ];

  const footerActions: UIDLNode[] = [
    buttonNode("cancel-btn", lang === "id" ? "Batal" : "Cancel", listRoute),
    ...(options.extraFormActions ?? []),
    buildSaveButton(meta, isNew, listRoute, lang),
  ];

  const useFullWidth = options.useFullWidth ?? (hasChildTables && !options.maxWidth);

  const headerNode = pageHeader(title, headerActions);

  const formFooterNode: UIDLNode = {
    id: "form-actions",
    type: "Toolbar",
    props: { className: "uidl-form-actions" },
    style: { ...MERIDIAN_FORM_FOOTER_STYLE },
    children: footerActions,
  };

  const errorNode = formErrorNode("form-error");

  let rootNode: UIDLNode;
  if (useFullWidth) {
    // No gap: TwoColumnForm rows sit flush and are separated by their own bottom rule.
    const formNode: UIDLNode = { id: "form", type: "Form", style: { display: "flex", flexDirection: "column" }, children: [...formContentNodes, ...childTableNodes] };
    rootNode = formPageWrapper([headerNode, formNode, errorNode, formFooterNode], true);
  } else {
    rootNode = formPageWrapper([formShell([headerNode, ...formContentNodes, ...childTableNodes, errorNode, formFooterNode], options.maxWidth)]);
  }

  return {
    version: "1.0.0",
    id: docId,
    name: title,
    state,
    dataSources: Object.keys(dataSources).length > 0 ? dataSources : undefined,
    root: rootNode,
  };
}
