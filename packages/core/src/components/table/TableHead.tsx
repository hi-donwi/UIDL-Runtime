import type { CSSProperties } from "react";
import { cn } from "../../utils/cn";
import { Icon } from "../icons";
import { alignClass, HIDE_BELOW_CELL, hideBelowOf, type DataTableColumn } from "./columns";

export type SortDirection = "asc" | "desc";

export interface TableSort {
  sortField?: string;
  sortDirection?: SortDirection;
  onSortChange?: (sort: { field: string; dir: SortDirection }) => void;
}

interface TableHeadProps extends TableSort {
  columns: DataTableColumn[];
  showIndex: boolean;
  hasActions: boolean;
  actionsLabel: string;
  trackInsets: CSSProperties[];
  windowed: boolean;
}

const HEAD_CELL = "h-row-mid border-b border-gray-200 dark:border-gray-800";

function ColumnHead({ column, style, sortField, sortDirection, onSortChange }: TableSort & { column: DataTableColumn; style: CSSProperties }) {
  const sortable = column.sortable && onSortChange;
  const sorted = sortable && sortField === column.key ? sortDirection ?? "asc" : undefined;
  const hideBelow = hideBelowOf(column);
  return (
    <th
      scope="col"
      role="columnheader"
      title={column.label}
      aria-sort={sorted && (sorted === "asc" ? "ascending" : "descending")}
      className={cn(HEAD_CELL, "min-w-0 whitespace-normal break-words text-start font-normal", alignClass(column), hideBelow && HIDE_BELOW_CELL[hideBelow])}
      style={style}
    >
      {sortable ? (
        <button type="button" className="uidl-table-sort" onClick={() => onSortChange({ field: column.key, dir: sorted === "asc" ? "desc" : "asc" })}>
          {column.label}
          {sorted && <Icon name={sorted === "asc" ? "chevron-up" : "chevron-down"} />}
        </button>
      ) : column.label}
    </th>
  );
}

export function TableHead({ columns, showIndex, hasActions, actionsLabel, trackInsets, windowed, ...sort }: TableHeadProps) {
  return (
    <thead role="rowgroup" className="sticky top-0 z-10 bg-white text-gray-700 dark:bg-gray-890 dark:text-gray-400">
      <tr role="row" style={{ height: "calc(var(--h-row-mid) + 1px)" }} aria-rowindex={windowed ? 1 : undefined}>
        {showIndex && (
          <th scope="col" role="columnheader" className={cn(HEAD_CELL, "pe-2 text-end font-normal")}>#</th>
        )}
        {columns.map((column, index) => (
          <ColumnHead key={column.key} column={column} style={trackInsets[index]} {...sort} />
        ))}
        {hasActions && (
          <th
            scope="col"
            role="columnheader"
            aria-label={actionsLabel}
            className={cn(HEAD_CELL, "pe-4 text-end text-sm font-normal")}
            style={trackInsets[trackInsets.length - 1]}
          />
        )}
      </tr>
    </thead>
  );
}
