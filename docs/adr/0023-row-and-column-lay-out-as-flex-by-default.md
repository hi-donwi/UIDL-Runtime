# ADR-0023: Row and Column lay out as flex by default

* **Status:** Accepted (2026-12-05)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

The React `Row` and `Column` rendered a plain `<div>`, so a document gave them their layout. A `Row` that named no display stacked its children one under another, like any block, and a `gap` on a `Row` or `Column` without one spaced nothing. The Flutter runtime renders the same nodes as Flutter's `Row` and `Column`, which are flex layouts, so one document laid out differently in the two runtimes.

The JSON documents the repository ships name `flex flex-row` or `flex flex-col` on each `Row` and `Column`, and a test holds each one that sets a gap to it. The documents the repository builds in TypeScript did not. Rendered in Chrome, before and after this change:

- `Column` nodes under 121 ids set a vertical gap between two or more children, such as the KPI cards of each company's dashboard in the reference app and the sections of its component gallery; the gap spaced nothing.
- The print formats wrote 47 `Row` nodes that spread their children to both ends (`justifyContent: "space-between"`): label and amount, the two signatures, the back button and the status. Each stacked its children, so a tax invoice showed its totals as label over amount and its signatures one under another.
- The settings page wrote its tabs as a `Row`, and showed them as a stack of buttons.

## Decision

1. `Row` renders `flex flex-row`, and `Column` renders `flex flex-col`. They come first in the class list, merged through `cn` (tailwind-merge), so a display or direction the document gives wins: `grid`, `hidden`, `block` or `inline-flex` replaces `flex`, and `flex-col` on a `Row` replaces `flex-row`. An inline `display` wins as before.
2. A `Column` keeps CSS's default alignment, `stretch`. A block child is as wide as it was in a block; an inline child, such as a button, now stretches across the column unless the document aligns it (`alignSelf`, or `items-start` on the column).
3. `Spacer` takes the free space with `flex-auto` in place of `flex-1`. `flex-1` sets flex-basis 0, which ignores the height or width a document gives the node, such as the signature spaces of the print formats (`h-12`, `h-14`). A `Spacer` without a size takes the free space as before.
4. `Stack`, `Container` and every other component are unchanged.
5. The package stylesheet carries these classes, `flex-auto` among them, so an app needs no new styles.

## Alternatives

| Option | Why not |
|---|---|
| Keep the plain element; fix each document | Every author has to remember it. The documents built in TypeScript show they do not, and the Flutter runtime lays out the same document as flex. |
| `items-start` on `Column` | Every child shrinks to its content: a table or card no longer spans the column. |
| An inline `display: flex` | An inline style beats every class, so a document could not make a `Row` a grid or hide it at a breakpoint. |
| A prop that turns flex on | Two layouts for one node to keep and test, and the default stays the one that differs from Flutter. |
| Keep `flex-1` on `Spacer`, and give each sized one `flex-none` | Every author has to remember it, and a document that sizes a `Spacer` loses the space until it changes. |

## Consequences

- Measured on 143 pages and documents, 107 routes of the reference app and 36 JSON documents, each at 1280 and 390 pixels wide, every node's box before and after: 1,328 `Row` and `Column` renderings changed from block to flex, and 745 of them moved a box, on 110 of the 286 page views. No box of a shipped JSON document moved. No page gained a horizontal scroll.
- The gaps those columns set now apply, and the rows of the print formats and the settings tabs lay out as they were written.
- Four things this made worse were changed. The 17 signature spaces of the print formats lost their height under `flex-1`, most of them all of it; `Spacer`'s `flex-auto` keeps it (above). In the documents built in TypeScript, the two buttons of the dashboard's invoice cards stretched across their cards and now keep their width (`alignSelf: "flex-start"`); the settings tabs ran past the edge of a phone screen and now wrap (`flex-wrap`); and the 47 spreading rows of the print formats squeezed their text into columns of a few words on a phone screen and now wrap onto a second line (`flex-wrap gap-x-4 gap-y-1`).
- In a `Row` or `Column` that was flex already, a `Spacer` with a size now starts from that size and adds its share of the free space, where `flex-1` ignored the size.
- A document that relied on a `Row` stacking its children changes: it gives the `Row` `flex-col`, or uses a `Column`. A document whose only display is a responsive one (`md:grid`) is flex below that breakpoint, where it was a block. Children of a `Column` no longer collapse their margins.
- The reference app's visual baselines are taken again.
