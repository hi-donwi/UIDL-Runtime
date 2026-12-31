import type { CSSProperties } from "react";
import { isNumericFormat, type CellFormat } from "../../utils/listCell";
import type { BadgeColor } from "../Badge";

export interface DataTableColumn {
  key: string;
  label: string;
  align?: "left" | "center" | "right";
  /**
   * ListCell's its column format rule — how this column's raw value is printed.
   * `status` renders StatusPill's coloured pill instead of text. Numeric formats are
   * right-aligned unless `align` says otherwise, matching Meridian's `isNumeric` rule.
   */
  format?: CellFormat;
  /**
   * Colours of this column's own status labels, for a `status` column: label to Badge colour,
   * compared trimmed and case-insensitively with the cell text. Entries win over the built-in
   * status colours, which stay the fallback. An unknown colour renders gray.
   */
  statusColors?: Record<string, BadgeColor>;
  /** What to print for a stored value, such as "Draft" for `draft`. Other values print as they are. */
  valueLabels?: Record<string, string>;
  /**
   * Fixed width of this column as a CSS length (`8rem`, `120px`, `12ch`, `20%`). Columns
   * without a width share what is left equally. Anything that is not a plain length is
   * ignored, so a document cannot inject other CSS through this field.
   */
  width?: string;
  /** Wrap long cell text onto more lines instead of truncating it with an ellipsis. */
  wrap?: boolean;
  /** Offers to sort by this column. The header is a button only when the table has `onSortChange`. */
  sortable?: boolean;
  /**
   * Hide this column below a viewport breakpoint (`sm` 40rem, `md` 48rem, `lg` 64rem), so a
   * narrow screen keeps the columns that identify the row instead of squeezing every column.
   */
  hideBelow?: DataTableBreakpoint;
}

export type DataTableBreakpoint = "sm" | "md" | "lg";

const DATA_TABLE_WIDTH = /^(?:\d+(?:\.\d+)?|\.\d+)(?:rem|em|px|ch|%)$/;

/** A column's width when it is a plain CSS length, otherwise undefined. */
export function dataTableColumnWidth(width: unknown): string | undefined {
  return typeof width === "string" && DATA_TABLE_WIDTH.test(width.trim()) ? width.trim() : undefined;
}

/**
 * The width of a status, date, number or check column in a table of five columns or fewer that
 * declares no width: two thirds of the share of a text column. Undefined keeps the shares equal.
 */
export function shortColumnWidth(columns: DataTableColumn[]): string | undefined {
  if (columns.length > 5 || columns.some((column) => dataTableColumnWidth(column.width))) return undefined;
  const short = columns.filter(isShortColumn).length;
  return short && short < columns.length ? `${200 / (3 * columns.length - short)}%` : undefined;
}

export const isShortColumn = (column: DataTableColumn) => Boolean(column.format) && column.format !== "text";

// Literal class names, so the stylesheet build keeps every breakpoint variant.
export const HIDE_BELOW_COL: Record<DataTableBreakpoint, string> = {
  sm: "hidden sm:table-column",
  md: "hidden md:table-column",
  lg: "hidden lg:table-column",
};
export const HIDE_BELOW_CELL: Record<DataTableBreakpoint, string> = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
};

export const hideBelowOf = (column: DataTableColumn): DataTableBreakpoint | undefined =>
  column.hideBelow && column.hideBelow in HIDE_BELOW_CELL ? column.hideBelow : undefined;

// Fixed-layout tables distribute the remaining width evenly. Logical padding restores the old grid tracks
// and gutters without depending on browser-specific handling of calc() widths on <col> elements.
const DATA_TABLE_GRID_GAP_REM = 1;

export function dataTableTrackInsets(index: number, trackCount: number, hasIndexColumn = true): CSSProperties {
  const isLastTrack = index === trackCount - 1;
  // Without the row numbers the first column starts the row, and takes the page gutter itself.
  const start = index === 0 && !hasIndexColumn ? DATA_TABLE_GRID_GAP_REM : (index * DATA_TABLE_GRID_GAP_REM) / trackCount;
  return {
    paddingInlineStart: `${start}rem`,
    paddingInlineEnd: `${((trackCount - index - 1) * DATA_TABLE_GRID_GAP_REM) / trackCount + (isLastTrack ? DATA_TABLE_GRID_GAP_REM : 0)}rem`,
  };
}

// Meridian right-aligns numeric fieldtypes without the column having to ask (ListCell's
// `cellClass`), so an explicit `align` is an override rather than the only source.
export const alignOfColumn = (column: DataTableColumn) =>
  column.align ?? (isNumericFormat(column.format) ? "right" : undefined);

export function alignClass(column: DataTableColumn): string | undefined {
  const align = alignOfColumn(column);
  return align === "right" ? "text-end" : align === "center" ? "text-center" : undefined;
}

/** The label of a stored value, when the column names one. */
export function valueLabelOf(column: DataTableColumn, raw: unknown): string | undefined {
  const labels = column.valueLabels;
  const key = String(raw);
  return labels && Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : undefined;
}
