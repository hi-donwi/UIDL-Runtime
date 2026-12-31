import { useMemo, useState, type HTMLAttributes } from "react";
import { formatMessage } from "../../i18n/runtimeMessages";
import { useRuntimeLocale, useRuntimeMessages } from "../../i18n/runtimeMessagesContext";
import { cn } from "../../utils/cn";
import type { CellFormatOptions } from "../../utils/listCell";
import type { DataTableAction, DataTableActionPresentation } from "../DataTableRowActions";
import { dataTableColumnWidth, isShortColumn, shortColumnWidth, dataTableTrackInsets, HIDE_BELOW_COL, hideBelowOf, type DataTableColumn } from "./columns";
import type { DataTableRowShared } from "./DataTableRow";
import { Paginator } from "./Paginator";
import { TableBody } from "./TableBody";
import { TableHead, type TableSort } from "./TableHead";
import { useTableWindow } from "./useTableWindow";

export type { DataTableColumn, DataTableBreakpoint } from "./columns";
export type { DataTableAction, DataTableActionPresentation } from "../DataTableRowActions";

export interface DataTableProps extends HTMLAttributes<HTMLDivElement>, TableSort {
  title?: string;
  dataSource?: string;
  /** Accessible name of a table that shows no `title`, for example because a heading above names it. */
  label?: string;
  columns?: DataTableColumn[];
  rows?: Array<Record<string, unknown>>;
  rowActions?: DataTableAction[];
  rowActionPresentation?: DataTableActionPresentation;
  emptyMessage?: string;
  /** While `loading` or `error`, a table without rows does not claim to be empty. */
  status?: string;
  /**
   * How the table reads on a narrow screen: `stack` turns each row into label and value lines,
   * `table` keeps the columns. Tables of three or more columns stack unless told otherwise.
   */
  narrowLayout?: "table" | "stack";
  /** Meridian numbers every list row in a narrow leading column. */
  showIndex?: boolean;
  /** Meridian's Paginator: page sizes [50, 100, 500, All], first one active. */
  paginate?: boolean;
  pageSizes?: number[];
  /**
   * `false` renders every row the table shows. By default a table that shows more than 100
   * rows renders only the rows near the screen (ADR-0020): find in page finds only those, a row
   * scrolled far away loses its focus, and a cell taller than its row leaves fewer rows above
   * the screen than the window means to keep. Only `false` turns windowing off.
   */
  windowing?: boolean;
  /**
   * Fired when a row action button is clicked, with the full row data and which action was
   * clicked (matched by `DataTableAction.event`, the JSON `events` key it maps to — wired by
   * RenderNode.tsx's `resolveEvents`). Not fired for actions with no `event` set.
   */
  onRowAction?: (row: Record<string, unknown>, action: DataTableAction, index: number) => void;
  /**
   * Meridian's List makes the whole row the affordance and has no action
   * column at all. Supplying this turns rows into buttons; `rowActions` stays for callers that
   * genuinely need per-row verbs.
   */
  onRowOpen?: (row: Record<string, unknown>, index: number) => void;
  /** BCP 47 tag used to format date and numeric cells. */
  locale?: string;
  /** ISO 4217 code used to format `currency` columns. */
  currency?: string;
}

// One empty list for every table without columns or actions, so that what the rows read stays
// the same object from one render to the next.
const NO_COLUMNS: DataTableColumn[] = [];
const NO_ACTIONS: DataTableAction[] = [];

/** Rows of a page above which the table scrolls in its own region, to keep its header. */
const LONG_TABLE_ROWS = 20;

function useCellOptions(locale: string | undefined, currency: string | undefined): CellFormatOptions {
  const messages = useRuntimeMessages();
  const runtimeLocale = useRuntimeLocale();
  const formatLocale = locale ?? runtimeLocale;
  return useMemo(
    () => ({
      ...(formatLocale ? { locale: formatLocale } : {}),
      ...(currency ? { currency } : {}),
      booleanLabels: { true: messages.booleanTrue, false: messages.booleanFalse },
    }),
    [formatLocale, currency, messages.booleanTrue, messages.booleanFalse],
  );
}

function usePages(rows: Array<Record<string, unknown>>, paginate: boolean, pageSizes: number[]) {
  const [pageNo, setPageNo] = useState(1);
  const [pageSize, setPageSize] = useState(pageSizes[0] ?? 50);
  const count = pageSize === -1 ? Math.max(rows.length, 1) : pageSize;
  const maxPages = Math.max(Math.ceil(rows.length / count), 1);
  const currentPage = Math.min(pageNo, maxPages);
  const pageStart = (currentPage - 1) * count;
  return {
    pageStart,
    visibleRows: paginate ? rows.slice(pageStart, pageStart + count) : rows,
    paginator: {
      itemCount: rows.length,
      pageNo: currentPage,
      count,
      maxPages,
      pageSizes,
      activePageSize: pageSize,
      onPageNo: (value: number) => setPageNo(Math.min(Math.max(1, value), maxPages)),
      onPageSize: (value: number) => {
        setPageNo(1);
        setPageSize(value);
      },
    },
  };
}

function TableTitle({ title }: { title: string }) {
  return (
    <>
      {/* SectionHeader's weight, as a real heading so the section is navigable. */}
      <h3 className="flex h-row-mid flex-shrink-0 items-center px-4 text-base font-semibold text-gray-900 dark:text-white">
        {title}
      </h3>
      <hr className="border-gray-200 dark:border-gray-800" />
    </>
  );
}

/** What a table without rows says: that it is loading, or that it is empty. */
function TableState({ status, emptyMessage }: { status?: string; emptyMessage?: string }) {
  const messages = useRuntimeMessages();
  // A failed load is reported by whoever loads; "empty" would be a false statement.
  if (status === "error") return null;
  const loading = status === "loading";
  return (
    <div className="uidl-table-empty" role={loading ? "status" : undefined}>
      <p>{loading ? messages.dataTableLoading : emptyMessage ?? messages.dataTableEmpty}</p>
    </div>
  );
}

/**
 * {List,ListCell} + components/Row: rows of one height on the page background, separated by
 * hairlines, under a filled header. Columns of numbers align right with tabular figures, and on a
 * narrow screen a wide table reads as a list.
 */
export function DataTable({
  title, label, dataSource: _dataSource, columns = NO_COLUMNS, rows = [], rowActions = NO_ACTIONS,
  rowActionPresentation, emptyMessage, status, narrowLayout, showIndex = true, paginate = true,
  pageSizes = [50, 100, 500, -1], windowing, onRowAction, onRowOpen, sortField, sortDirection,
  onSortChange, locale, currency, ...props
}: DataTableProps) {
  const messages = useRuntimeMessages();
  const name = title || label;
  const cellOptions = useCellOptions(locale, currency);
  const { pageStart, visibleRows, paginator } = usePages(rows, paginate, pageSizes);
  const allowWindow = windowing !== false && !columns.some((column) => column.wrap);
  const { regionRef, bodyRef, windowed, rowWindow } = useTableWindow(visibleRows.length, allowWindow);

  const actionTracks = rowActions.length > 0 ? 1 : 0;
  const gridTrackCount = Math.max(columns.length + actionTracks, 1);
  const columnCount = Math.max((showIndex ? 1 : 0) + columns.length + actionTracks, 1);
  const trackInsets = useMemo(
    () => Array.from({ length: gridTrackCount }, (_, index) => dataTableTrackInsets(index, gridTrackCount, showIndex)),
    [gridTrackCount, showIndex],
  );
  const shared = useMemo<DataTableRowShared>(
    () => ({ columns, showIndex, rowActions, rowActionPresentation, cellOptions, trackInsets, messages, onRowAction, onRowOpen }),
    [columns, showIndex, rowActions, rowActionPresentation, cellOptions, trackInsets, messages, onRowAction, onRowOpen],
  );
  const stacks = (narrowLayout ?? (columns.length >= 3 ? "stack" : "table")) === "stack";
  const shortWidth = shortColumnWidth(columns);

  return (
    <section
      {...props}
      aria-busy={status === "loading" || undefined}
      className={cn("uidl-table-section flex flex-col overflow-hidden text-base", stacks && "uidl-table-stack", props.className)}
    >
      {title && <TableTitle title={title} />}
      <div
        ref={regionRef}
        className={cn("min-w-0 flex-1 overflow-y-auto", visibleRows.length > LONG_TABLE_ROWS && "uidl-table-long")}
        role="region"
        aria-label={name ? formatMessage(messages.dataTableRegion, { title: name }) : messages.dataTableRegionUntitled}
        tabIndex={0}
      >
        <table
          role="table"
          aria-label={name || messages.dataTable}
          aria-rowcount={windowed ? visibleRows.length + 1 : undefined}
          className="uidl-table w-full min-w-0 table-fixed text-base"
          style={{ borderCollapse: "separate", borderSpacing: 0 }}
        >
          <colgroup>
            {showIndex && <col style={{ width: "2.5rem" }} />}
            {columns.map((column) => {
              const width = dataTableColumnWidth(column.width) ?? (isShortColumn(column) ? shortWidth : undefined);
              const hideBelow = hideBelowOf(column);
              return <col key={column.key} className={hideBelow && HIDE_BELOW_COL[hideBelow]} style={width ? { width } : undefined} />;
            })}
            {actionTracks > 0 && <col />}
          </colgroup>
          <TableHead
            columns={columns}
            showIndex={showIndex}
            hasActions={actionTracks > 0}
            actionsLabel={rowActionPresentation?.columnAriaLabel ?? messages.rowActions}
            trackInsets={trackInsets}
            windowed={windowed}
            sortField={sortField}
            sortDirection={sortDirection}
            onSortChange={onSortChange}
          />
          <TableBody
            bodyRef={bodyRef}
            rows={visibleRows}
            pageStart={pageStart}
            windowed={windowed}
            rowWindow={rowWindow}
            columnCount={columnCount}
            shared={shared}
          />
        </table>
      </div>

      {rows.length > 0 && paginate && (
        <div className="mt-auto">
          <hr className="border-gray-200 dark:border-gray-800" />
          <Paginator {...paginator} />
        </div>
      )}
      {rows.length === 0 && <TableState status={status} emptyMessage={emptyMessage} />}
    </section>
  );
}
