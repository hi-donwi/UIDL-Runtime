import { event, prop } from "./descriptors";

export const dataTableProps = [
  prop("title", "string"),
  prop("label", "string", "Accessible name of a table that shows no title."),
  prop("dataSource", "string", "Name of a document data source resolved to rows."),
  prop(
    "columns",
    "array",
    "Array of { key, label, align?, format?, statusColors?, width?, wrap?, hideBelow?, sortable? } columns. `sortable: true` offers to sort by the column when `onSortChange` is set. `format` is one of text | currency | number | integer | date | status | check and drives how the value is printed (status renders a coloured pill; numeric formats right-align). `statusColors` maps a status column's own labels to pill colours (gray | orange | green | red | yellow | blue | indigo | pink | purple | teal), compared case-insensitively; unlisted labels use the built-in status colours. `width` is a CSS length (rem | em | px | ch | %) fixing the column width; columns without one share the rest. `wrap: true` wraps long text instead of truncating it. `hideBelow` (sm | md | lg) hides the column on narrower viewports.",
  ),
  prop("rows", "array", "Static row objects. Prefer dataSource for adapter-backed data."),
  prop("rowActions", "array", "Array of { label, event?, visibleWhen? } row actions. visibleWhen is a UIDL expression evaluated against data.row for each row. Omit for a Meridian-style list where the row itself opens the record."),
  prop("rowActionPresentation", "object", "Optional row action presentation: { mode: buttons | menu, triggerLabel?, triggerAriaLabel?, menuLabel?, columnAriaLabel? }. Defaults to inline buttons."),
  prop("emptyMessage", "string"),
  prop("showIndex", "boolean"),
  prop("paginate", "boolean"),
  prop("pageSizes", "array"),
  prop(
    "windowing",
    "boolean",
    "`false` renders every row. By default a table that shows more than 100 rows renders only the rows near the screen, and find in page finds only those. Turn windowing off when every row must be in the page, or when a cell can be taller than its row. Only `false` turns it off.",
  ),
  prop("locale", "string", "BCP 47 tag used to format date and numeric cells."),
  prop("currency", "string", "ISO 4217 code used to format `currency` columns."),
  prop("status", "string", "While `loading` or `error`, a table without rows does not claim to be empty.", { bindable: true }),
  prop("narrowLayout", "enum", "How the table reads on a phone. Three or more columns stack by default.", { values: ["table", "stack"] }),
  prop("sortField", "string", "Key of the column the rows are sorted by.", { bindable: true }),
  prop("sortDirection", "enum", "Direction of that sort.", { values: ["asc", "desc"], bindable: true }),
];

export const dataTableEvents = [
  event("onRowAction", "rowAction", "Fires for row action buttons; named row action events are also supported."),
  event("onOpen", "rowAction", "Fires when a row is activated (click or Enter/Space), with that row's data."),
  event("onSortChange", "rowAction", "Fires when a sortable column header is chosen, with { field, dir }."),
];
