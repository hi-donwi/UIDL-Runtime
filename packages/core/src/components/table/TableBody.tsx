import type { RefObject } from "react";
import type { RowWindow } from "./rowWindowTypes";
import { DataTableRow, type DataTableRowShared } from "./DataTableRow";

interface SpacerProps {
  /** How many rows the spacer stands for. */
  rows: number;
  /** The distance from one row to the next in px, or 0 while not measured. */
  pitch: number;
  /** The last row of the table has no separator, so a spacer that holds it is 1px shorter. */
  holdsLastRow: boolean;
  columnCount: number;
}

/**
 * A row that stands for rows a windowed table does not render, as tall as they are: the
 * measured distance between rows, or the theme's row height until there is one (ADR-0020).
 */
function Spacer({ rows, pitch, holdsLastRow, columnCount }: SpacerProps) {
  const height = pitch > 0
    ? `${rows * pitch - (holdsLastRow ? 1 : 0)}px`
    : `calc(${rows} * (var(--h-row-mid) + 1px)${holdsLastRow ? " - 1px" : ""})`;
  return (
    <tr aria-hidden="true" data-row-spacer="" style={{ height, overflowAnchor: "none" }}>
      <td colSpan={columnCount} style={{ padding: 0, border: 0 }} />
    </tr>
  );
}

/**
 * A key of its own for each row: the row's `id`, else its `name`, else its position, and a
 * suffix for each repeat of a key already taken. Two rows can share an `id`, and the position
 * of a row without one can read like another row's `id`.
 */
function rowKeysOf(rows: Array<Record<string, unknown>>, firstIndex: number): string[] {
  const taken = new Set<string>();
  return rows.map((row, offset) => {
    const base = String(row.id ?? row.name ?? firstIndex + offset);
    let key = base;
    for (let repeat = 1; taken.has(key); repeat += 1) key = `${base}~${repeat}`;
    taken.add(key);
    return key;
  });
}

interface TableBodyProps {
  bodyRef: RefObject<HTMLTableSectionElement | null>;
  /** The rows of the current page. */
  rows: Array<Record<string, unknown>>;
  /** The position of the page's first row among all rows. */
  pageStart: number;
  windowed: boolean;
  rowWindow: RowWindow;
  columnCount: number;
  shared: DataTableRowShared;
}

export function TableBody({ bodyRef, rows, pageStart, windowed, rowWindow, columnCount, shared }: TableBodyProps) {
  const rendered = windowed ? rows.slice(rowWindow.start, rowWindow.end) : rows;
  const first = windowed ? rowWindow.start : 0;
  const keys = rowKeysOf(rendered, pageStart + first);
  return (
    <tbody ref={bodyRef} role="rowgroup">
      {windowed && rowWindow.start > 0 && (
        <Spacer rows={rowWindow.start} pitch={rowWindow.pitch} holdsLastRow={false} columnCount={columnCount} />
      )}
      {rendered.map((row, offset) => (
        <DataTableRow
          key={keys[offset]}
          row={row}
          index={pageStart + first + offset}
          isLastRow={first + offset === rows.length - 1}
          ariaRowIndex={windowed ? first + offset + 2 : undefined}
          shared={shared}
        />
      ))}
      {windowed && rowWindow.end < rows.length && (
        <Spacer rows={rows.length - rowWindow.end} pitch={rowWindow.pitch} holdsLastRow columnCount={columnCount} />
      )}
    </tbody>
  );
}
