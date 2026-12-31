import { memo, type CSSProperties, type MouseEvent } from "react";
import { evaluate } from "../../expr/evaluate";
import { formatMessage, type RuntimeMessages } from "../../i18n/runtimeMessages";
import { cn } from "../../utils/cn";
import { formatCellValue, statusColor, type CellFormatOptions } from "../../utils/listCell";
import { Badge } from "../Badge";
import { DataTableRowActions, type DataTableAction, type DataTableActionPresentation } from "../DataTableRowActions";
import { alignClass, HIDE_BELOW_CELL, hideBelowOf, valueLabelOf, type DataTableColumn } from "./columns";

/** What every row of a table reads besides its own row. */
export interface DataTableRowShared {
  columns: DataTableColumn[];
  showIndex: boolean;
  rowActions: DataTableAction[];
  rowActionPresentation?: DataTableActionPresentation;
  cellOptions: CellFormatOptions;
  /** The inline insets of each grid track, the action column last. */
  trackInsets: CSSProperties[];
  messages: RuntimeMessages;
  onRowAction?: (row: Record<string, unknown>, action: DataTableAction, index: number) => void;
  onRowOpen?: (row: Record<string, unknown>, index: number) => void;
}

interface DataTableRowProps {
  row: Record<string, unknown>;
  /** The position of the row in the table's rows, which its handlers are called with. */
  index: number;
  /** The last row of the table has no separator under it. */
  isLastRow: boolean;
  /** The row's place among the rows of the table, header first, while the table is windowed. */
  ariaRowIndex?: number;
  shared: DataTableRowShared;
}

function isActionVisible(action: DataTableAction, row: Record<string, unknown>): boolean {
  if (action.visibleWhen === undefined) return true;
  try {
    return Boolean(evaluate(action.visibleWhen, { data: { row } }));
  } catch {
    // A broken optional condition must not expose a row action or break the table render.
    return false;
  }
}

const separatorClass = (isLastRow: boolean) =>
  isLastRow ? undefined : "border-b border-gray-200 dark:border-gray-800";

/** The button that opens a row for the keyboard; the rest of the row opens it for a pointer. */
function OpenButton({ label, onOpen, className, children }: {
  label: string;
  onOpen: () => void;
  className: string;
  children: React.ReactNode;
}) {
  const open = (event: MouseEvent) => {
    event.stopPropagation();
    onOpen();
  };
  return (
    <button
      type="button"
      aria-label={label}
      onClick={open}
      className={cn("uidl-table-open rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500", className)}
    >
      {children}
    </button>
  );
}

function cellContent(column: DataTableColumn, raw: unknown, options: CellFormatOptions) {
  const label = valueLabelOf(column, raw);
  const text = label ?? formatCellValue(raw, column.format, options);
  if (column.format === "status" && text) {
    // A colour named for the stored value wins over one for the printed label.
    const known = statusColor(String(raw), column.statusColors);
    const color = known === "gray" ? statusColor(text, column.statusColors) : known;
    return <Badge label={text} color={color} variant="pill" />;
  }
  // Nothing to print: the cell is marked, so that a stacked row leaves out its label too.
  if (!text) return null;
  return column.wrap
    ? <span className="block whitespace-normal break-words py-2">{text}</span>
    : <span className="block truncate" title={text}>{text}</span>;
}

function DataCell({ column, cellIndex, row, index, isLastRow, shared }: DataTableRowProps & { column: DataTableColumn; cellIndex: number }) {
  const raw = row[column.key];
  const content = cellContent(column, raw, shared.cellOptions);
  const opens = shared.onRowOpen && !shared.showIndex && cellIndex === 0;
  const hideBelow = hideBelowOf(column);
  return (
    <td
      role="cell"
      data-label={column.label}
      data-empty={content === null ? "" : undefined}
      className={cn(
        "h-row-mid min-w-0 text-gray-900 dark:text-gray-300",
        separatorClass(isLastRow),
        alignClass(column),
        hideBelow && HIDE_BELOW_CELL[hideBelow],
      )}
      style={shared.trackInsets[cellIndex]}
    >
      {opens ? (
        <OpenButton
          label={formatMessage(shared.messages.openRow, { row: String(raw ?? index + 1) })}
          onOpen={() => shared.onRowOpen?.(row, index)}
          className="block w-full text-start"
        >
          {content}
        </OpenButton>
      ) : content}
    </td>
  );
}

function IndexCell({ row, index, isLastRow, shared }: DataTableRowProps) {
  const rowNumber = index + 1;
  return (
    <th
      scope="row"
      role="rowheader"
      className={cn("h-row-mid pe-2 text-end font-normal text-gray-700 dark:text-gray-400", separatorClass(isLastRow))}
    >
      {shared.onRowOpen ? (
        <OpenButton
          label={formatMessage(shared.messages.openRow, { row: rowNumber })}
          onOpen={() => shared.onRowOpen?.(row, index)}
          className="min-h-6 min-w-6"
        >
          {rowNumber}
        </OpenButton>
      ) : rowNumber}
    </th>
  );
}

/**
 * One row of a DataTable. It renders again only when its row, its position or what every row
 * reads is another object: a write that replaces one row (ADR-0016) renders that row alone.
 */
export const DataTableRow = memo(function DataTableRow(props: DataTableRowProps) {
  const { row, index, isLastRow, ariaRowIndex, shared } = props;
  const { columns, showIndex, rowActions, rowActionPresentation, trackInsets, onRowAction, onRowOpen } = shared;
  return (
    <tr
      role="row"
      style={{ height: isLastRow ? "var(--h-row-mid)" : "calc(var(--h-row-mid) + 1px)" }}
      className={cn("hover:bg-gray-50 dark:hover:bg-gray-850", onRowOpen && "cursor-pointer")}
      data-row-id={String(row.id ?? row.name ?? index)}
      aria-rowindex={ariaRowIndex}
      onClick={onRowOpen ? () => onRowOpen(row, index) : undefined}
    >
      {showIndex && <IndexCell {...props} />}
      {columns.map((column, cellIndex) => (
        <DataCell key={column.key} {...props} column={column} cellIndex={cellIndex} />
      ))}
      {rowActions.length > 0 && (
        <td role="cell" className={cn("h-row-mid text-end", separatorClass(isLastRow))} style={trackInsets[trackInsets.length - 1]}>
          <DataTableRowActions
            actions={rowActions.filter((action) => isActionVisible(action, row))}
            presentation={rowActionPresentation}
            onAction={(action) => onRowAction?.(row, action, index)}
          />
        </td>
      )}
    </tr>
  );
});
