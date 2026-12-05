# ADR-0020: A long DataTable renders the rows near the screen

* **Status:** Accepted (2026-12-04)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

`DataTable` rendered every row it showed. Its own pages hold 50 rows by default and a compiled list pages on the server. But a page of 500 rows, the page size "All", a table with `paginate: false`, and a compiled list that asked for every row (page size -1, capped only when the host declares `limits.maxPageSize`) put every row in the DOM.

The cost grows with the rows. Measured in Chrome (headless, on a laptop, React in production mode), a table of 5,000 rows and eight columns took about 380 ms to mount with its layout. A write that changed one row took about 60 ms, because the whole table rendered again and every cell was formatted and compared again. A table of 500 rows took about 70 ms to mount and 11 ms for such a write, and a page of 50 rows of the same 5,000 took under 20 ms and 2 ms. A CPU profile of mounting 1,000 rows in jsdom put about 70 percent of the time in jsdom, react-dom and react, and less than 3 percent in the table's own code: the cost is the number of elements.

Rows were keyed by their `id`, else their `name`, else their position, so two rows could share a key.

## Decision

1. **Every row has a key of its own**: the row's `id`, else its `name`, else its position, with a suffix for each repeat of a key already taken.
2. **A row is a memoized component.** It renders again only when its row object, its position or what every row reads is another object. What every row reads is the columns, the actions, the locale, the currency, the messages and the handlers. A write that replaces one row (ADR-0016) renders that row.
3. **A table that shows more than 100 rows renders only the rows near the screen.** The window holds every row that meets the part of the table that its scrolling region and the viewport let through, and 10 more on each side. Both edges of the window sit on a multiple of 10 rows, so the window moves every few rows. When no row is on screen, the window holds the 10 rows nearest the screen. A spacer row above the window and one below stand for the other rows, and each is as tall as the rows it stands for. This holds whether the region scrolls or the page does.
4. **The window follows the screen.** The table measures the window once it is laid out, before it is painted. It measures again before the next frame is painted after any of these: a scroll in its document or in any shadow root it is in, a resize of the window, or a change of size of its region or its body. The new window renders in that frame callback (`flushSync`), so a fast scroll never paints a spacer where rows belong.
5. **Every row is as tall as the next.** The separator and `--h-row-mid` set the height of a row, and the table measures the distance between two rendered rows in its own pixels, even under a transform that scales it. Before the table can measure (there is no layout yet, as in jsdom, or it is hidden), it renders its first 40 rows, and the spacer takes its height from the theme: `calc(N * (var(--h-row-mid) + 1px))`.
6. **A table with a wrapping column renders every row**, as before, because its rows are not all as tall.
7. **A table rendered to HTML renders every row**: on the server, and while hydrating what the server rendered. Server HTML therefore holds every row, both for a page without script and for a printout. After hydration, the table renders the window.
8. **A windowed table tells assistive technology what it holds**: `aria-rowcount` on the table, `aria-rowindex` on each row, and `aria-hidden` on the spacers.
9. **A windowed table renders every row while the page is printed**: from `beforeprint`, before the browser lays the page out for print, to `afterprint`.
10. **A document can turn windowing off.** `windowing: false` on a `DataTable` renders every row it shows, as a table of 100 rows or fewer does. Only `false` turns it off: a missing value, or a binding that resolves to `null`, keeps the window. It is for a table whose cells can be taller than its rows, and for a page where find in page must find every row.

## Alternatives

| Alternative | Why not |
|---|---|
| Cap "All" and `paginate: false` at some number of rows | Takes rows away from the user, or adds pages the document did not ask for |
| Render rows in batches as the user scrolls ("show more") | Once the user reaches the end, every row is mounted again, with the same cost for every write |
| Page only on the server | A host's own data source and a table with `paginate: false` stay unbounded |
| `content-visibility: auto` on the rows | Containment does not apply to table rows, and React would still mount every row |
| A windowing library | Such libraries position rows absolutely in a container of fixed height. The table keeps its own layout (`table-fixed`, the `colgroup`, the sticky header) and the page mode, where the window scrolls |
| Measure every row, for rows of any height | Only a wrapping column makes rows of different heights, and such a table renders whole |
| Render the new window in React's next task | That task can come after the frame is painted, so a fast scroll would show a spacer for a frame |
| No prop: every long table is windowed | A table whose cells can be taller than its rows, or a page that find in page must search whole, would have no way to render every row |

## Consequences

Measured results, in Chrome 158 (headless, on a laptop, React production builds, five alternating rounds), compared with the memoized rows alone:

- **Mount, 5,000 rows:** about 5 ms instead of about 375 ms (79 times as fast), with 30 rows in the DOM instead of 5,000. When the page scrolls instead of the region, about 60 times as fast.
- **Write to one row, 5,000 rows:** under 1 ms instead of 13 to 18 ms.
- **Mount, 500 rows:** about 2.2 times as fast.
- **Scrolling:** a scroll through 5,000 rows at 600 or 1,200 px per frame holds 60 frames per second, as before. Every frame painted (3,912 checked) shows the right rows with no gap.
- **Unchanged:** the scroll height is the same to the pixel, and the printout is the same (173 pages for 5,000 rows, in a PDF of the same size).

Other effects:

- Find in page finds only the rows rendered, unless the document sets `windowing: false`. A host test that looks for a row far down a long table finds it once the table is scrolled there. In jsdom, which lays nothing out, the table holds its first 40 rows.
- A row scrolled far out of view is unmounted, so focus inside it is lost. A row action menu already closes on scroll.
- The window counts rows by the measured height. A cell taller than its row, such as text under a very large minimum font size in a column that does not wrap, pushes the rows below it down, and the window then keeps fewer rows above the screen than it means to. Past 10 rows of difference, the top of the screen shows the spacer. A document whose cells can be that tall sets `windowing: false` (decision 10).
- A scrolling container further out than the table's region only clips what the window holds. The window may hold rows that the container hides, but never fewer rows than the container shows.
- The table listens for scrolls only while it is windowed, and measures at most once per frame.
- A table of 100 rows or fewer renders as before, apart from the memoized rows.
