import type { CSSProperties, HTMLAttributes } from "react";
import { formatMessage } from "../../i18n/runtimeMessages";
import { useRuntimeMessages } from "../../i18n/runtimeMessagesContext";
import { ChevronIcon } from "./ChevronIcon";

interface PaginatorProps {
  itemCount: number;
  pageNo: number;
  count: number;
  maxPages: number;
  pageSizes: number[];
  activePageSize: number;
  onPageNo: (value: number) => void;
  onPageSize: (value: number) => void;
}

/**
 * Paginator — an intrinsically wrapping row: range on the
 * start edge, page stepper centered, page-size selector on the end edge. The size selector is
 * hidden until there are more rows than the smallest page size, which is why short demo lists
 * show only "1 - 3" and "1 / 1".
 */
export function Paginator({
  itemCount,
  pageNo,
  count,
  maxPages,
  pageSizes,
  activePageSize,
  onPageNo,
  onPageSize,
}: PaginatorProps) {
  const messages = useRuntimeMessages();
  const visibleSizes = pageSizes.filter((size) =>
    size === -1 ? itemCount >= (pageSizes[0] ?? 50) : itemCount >= size,
  );

  return (
    <nav
      aria-label={messages.pagination}
      className="uidl-pagination text-sm"
      data-pages={maxPages}
      data-empty={itemCount === 0 ? "" : undefined}
    >
      <div className="uidl-pagination-range">
        {`${itemCount === 0 ? 0 : (pageNo - 1) * count + 1} - ${Math.min(pageNo * count, itemCount)}`}
      </div>

      <div className="uidl-pagination-stepper">
        <button
          type="button"
          aria-label={messages.previousPage}
          onClick={() => onPageNo(pageNo - 1)}
          disabled={pageNo <= 1}
          className="uidl-pagination-button"
          style={PAGINATION_TARGET_STYLE}
        >
          <ChevronIcon direction="left" />
        </button>
        <div className="uidl-pagination-status" role="status" aria-label={formatMessage(messages.pageStatus, { page: pageNo, pages: maxPages })}>
          <span>{pageNo}</span>
          <span aria-hidden="true">/</span>
          <span>{maxPages}</span>
        </div>
        <button
          type="button"
          aria-label={messages.nextPage}
          onClick={() => onPageNo(pageNo + 1)}
          disabled={pageNo >= maxPages}
          className="uidl-pagination-button"
          style={PAGINATION_TARGET_STYLE}
        >
          <ChevronIcon direction="right" />
        </button>
      </div>

      <div className="uidl-pagination-sizes">
        {visibleSizes.length > 0 && (
          <div role="group" aria-label={messages.itemsPerPage} className="uidl-pagination-size-options">
            {visibleSizes.map((size) => (
              <button
                key={size}
                type="button"
                onClick={() => onPageSize(size)}
                aria-pressed={activePageSize === size || (activePageSize === itemCount && size === -1)}
                className="uidl-pagination-size"
              >
                {size === -1 ? messages.pageSizeAll : size}
              </button>
            ))}
          </div>
        )}
      </div>
    </nav>
  );
}

// Keep hit geometry independent of broad host action-button rules. The glyph remains 16px.
const PAGINATION_TARGET_STYLE: CSSProperties = {
  inlineSize: "2.5rem",
  blockSize: "2.5rem",
  minInlineSize: "2.5rem",
  minBlockSize: "2.5rem",
  padding: "0.625rem",
  flexShrink: 0,
};

export interface PageBarProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  /** Rows in the whole result, not just the loaded page — a server total. */
  total?: number;
  page?: number;
  pageSize?: number;
  pageSizes?: number[];
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
}

/**
 * Paginator as a document-addressable widget, for lists whose paging happens on the
 * server. DataTable's built-in paginator slices the rows it was handed, which is the wrong
 * answer when the query already returned exactly one page: it would report "1 - 1 / 1" no
 * matter how many records exist. This one is told the real total and reports the state the
 * document holds, so a generated list can page for real instead of carrying the fixed
 * "Displaying records" caption and Previous/Next buttons that jumped to pages 1 and 2.
 *
 * The arithmetic (page count, clamping, the visible range) lives here because the JSON
 * expression language has no arithmetic — and should not grow any just to count pages.
 */
export function PageBar({
  total = 0,
  page = 1,
  pageSize = 20,
  pageSizes = [50, 100, 500, -1],
  onPageChange,
  onPageSizeChange,
  ...props
}: PageBarProps) {
  const count = pageSize === -1 ? Math.max(total, 1) : pageSize;
  const maxPages = Math.max(Math.ceil(total / count), 1);
  const currentPage = Math.min(Math.max(page, 1), maxPages);

  return (
    <div {...props}>
      <Paginator
        itemCount={total}
        pageNo={currentPage}
        count={count}
        maxPages={maxPages}
        pageSizes={pageSizes}
        activePageSize={pageSize}
        onPageNo={(value) => onPageChange?.(Math.min(Math.max(1, value), maxPages))}
        onPageSize={(value) => {
          onPageChange?.(1);
          onPageSizeChange?.(value);
        }}
      />
    </div>
  );
}
