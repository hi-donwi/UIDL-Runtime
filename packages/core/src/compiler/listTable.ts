/* The table of a generated list: its columns, its sorting and what it says without rows. */
import type { UIDLNode } from "../types";
import type { Language } from "../utils/i18n";
import type { CellFormat } from "../utils/listCell";
import type { FieldWidget, HostCapabilities, ListPageMeta, UiPolicy } from "./types.js";

/**
 * Maps a field's editor widget to how its value is *printed* in a list — the split Meridian
 * makes between a Control and `the column format rule`. `statusField` wins over the widget because a status
 * is authored as a Select but rendered as a StatusPill.
 */
function cellFormatFor(
  field: string,
  fieldMeta: { widget?: FieldWidget; format?: CellFormat } | undefined,
  statusField: string | undefined,
): CellFormat {
  if (statusField && field === statusField) return "status";
  // An explicit format wins: only the host knows whether a number box holds money or a rate.
  if (fieldMeta?.format) return fieldMeta.format;
  const widget = fieldMeta?.widget;
  if (widget === "Currency") return "currency";
  if (widget === "Date") return "date";
  if (widget === "Checkbox" || widget === "Switch") return "check";
  return "text";
}

const SORT_ACTIONS = [
  { setState: { path: "sortField", value: { $bind: "event.field" } } },
  { setState: { path: "sortDir", value: { $bind: "event.dir" } } },
  { setState: { path: "page", value: 1 } },
];

/** Headers sort only where the host says which fields its query can sort by. */
function columnsOf(meta: ListPageMeta, lang: Language, hostCapabilities: HostCapabilities) {
  const sortable = new Set(hostCapabilities.queries?.find((query) => query.collection === meta.name)?.sortableFields);
  return meta.columns.map((column) => {
    const fieldMeta = meta.fields.find((field) => field.key === column.field);
    const options = Array.isArray(fieldMeta?.options) ? fieldMeta.options : undefined;
    return {
      key: column.field,
      label: fieldMeta?.label[lang] ?? column.field,
      width: column.width,
      format: cellFormatFor(column.field, fieldMeta, meta.statusField),
      // Numeric alignment is the widget's own rule; only an explicit override is carried across.
      ...(column.align ? { align: column.align } : {}),
      ...(sortable.has(column.field) ? { sortable: true } : {}),
      ...(options ? { valueLabels: Object.fromEntries(options.map((option) => [option.value, option.label])) } : {}),
      ...(meta.statusColors && column.field === meta.statusField ? { statusColors: meta.statusColors } : {}),
    };
  });
}

interface ListTableInput {
  meta: ListPageMeta;
  id: string;
  lang: Language;
  options: { hostCapabilities: HostCapabilities; uiPolicy?: UiPolicy };
  rowActions: Array<{ label: string; event?: string }>;
  rowOpenActions: Array<Record<string, unknown>>;
}

/**
 * No `title`: the page header already names the list. No row numbers: a list's first column
 * names the record, and the row itself is what opens it.
 */
export function listTableNode({ meta, id, lang, options, rowActions, rowOpenActions }: ListTableInput): UIDLNode {
  const columns = columnsOf(meta, lang, options.hostCapabilities);
  const sorts = columns.some((column) => column.sortable);
  const empty = meta.emptyMessage?.[lang] ?? meta.emptyMessage?.en;
  return {
    id,
    type: "DataTable",
    style: { width: "w-full" },
    props: {
      dataSource: "rows",
      columns,
      rowActions,
      showIndex: meta.showIndex ?? false,
      paginate: false,
      status: { $bind: "state.$data.rows.status" },
      ...(empty ? { emptyMessage: empty } : {}),
      sortField: { $bind: "state.sortField" },
      sortDirection: { $bind: "state.sortDir" },
      locale: lang === "id" ? "id-ID" : "en-US",
      ...(options.uiPolicy?.currency ? { currency: options.uiPolicy.currency } : {}),
    },
    events: {
      onOpen: rowOpenActions,
      ...(sorts ? { onSortChange: SORT_ACTIONS } : {}),
    },
  };
}

/** The query filter of each list filter; an unchosen one is left out. */
export function listQueryFilters(meta: ListPageMeta) {
  return (meta.filters ?? []).map((filter) => ({
    field: filter.field,
    op: filter.widget === "DateRange" ? "between" : "eq",
    value: { $bind: `state.filter_${filter.field}` },
    omitWhenEmpty: true,
  }));
}

export function createButtonNode(meta: ListPageMeta, lang: Language, actions: Array<Record<string, unknown>>): UIDLNode {
  const label = meta.createLabel?.[lang] ?? (lang === "id" ? `+ ${meta.label.id}` : `+ New ${meta.label.en}`);
  return { id: "create-new-btn", type: "Button", props: { label, variant: "primary" }, events: { onClick: actions } };
}
