# Rendering — which nodes a document shows

*Status: **Approved** for spec 1.x. ADR: `docs/adr/0027-every-runtime-shows-the-same-nodes.md`.
Reference: `packages/core/src/renderer/`. Cases: `conformance/cases/render/`.*

How a widget looks belongs to the runtime that draws it. Which nodes are shown, in which order,
with which ids and which props, belongs to the document, and is the same on every runtime.

## Order of the steps

For each node, from the root down:

1. **Definition.** A node with a `componentId` becomes an instance of that definition.
2. **Visibility.** `visibility.condition` is evaluated. A node whose condition is not true is not
   shown, nor is anything inside it, and it leaves no placeholder.
3. **Repeat.** A node with a `repeat` is shown once for each row. Its condition is evaluated again
   for each item, so it can hide single rows. In the first evaluation, before there is a row, what
   `local.<itemName>` names is undefined.
4. **Props.** Each prop that is a `$bind` or an `$expr` gets its value. Any other prop is passed on
   as it is written, also when something inside it looks like a binding.
5. **What is inside.** The `children`, then the content of each slot. The slots follow in the order
   in which the document writes them.

## Definitions

An instance is the content of `definitions[componentId]` with what the instance says on top:

- The `id` is the one of the instance. The `type` is the one of the definition.
- `props`, `style` and `events` are merged key by key, and the instance wins.
- `children` of the instance replace those of the definition as a whole, also when the list is
  empty. Each slot of the instance replaces the slot of that name.
- `visibility`, `repeat`, `themeRef` and `testId` of the instance replace those of the definition.
- A node that comes from the definition gets the id `<id of the instance>__<its own id>`, so two
  instances share no id. A node the instance was given keeps its id.

A definition is a circle when its own content holds an instance of it. What an instance is given,
as children or in a slot, belongs to the place where the instance was written: a card may hold a
card. An instance of a circle, or of a definition the document does not have, is not expanded. The
runtime reports it, and shows the rest of the document unless its host lets the render fail.

## Repeat

`repeat.dataSource` is the name of a data source, or the rows themselves.

- Each item is the node with the id `<id>-repeat-<index>`. The items take the place of the node
  among its siblings. The nodes inside an item keep their ids.
- The item and everything inside it read the row as `local.<itemName>` (`item` when the document
  names none) and its place, from 0, as `local.index`. A repeat inside a repeat adds a `local` layer
  over the outer one (`state.md`).
- The item receives the row as a prop named `<itemName>`. A row is data: a `$bind` or an `$expr` in
  it is not resolved.
- An empty list shows nothing. A `dataSource` that gives no list leaves the node as it is, shown
  once.

## Rows of a data source

A node whose `dataSource` prop names a data source, and that has no `rows` prop, receives the rows
as `rows`. A `$query` source has an empty list until it has run (`queries.md`).

## Limits

A runtime shows at most 100,000 nodes, unless its host sets another number. A hidden node counts,
and so does each item of a repeat. A document over the limit fails as a whole with the code
`RENDER`; no part of it is shown (ADR-0026). A runtime may also limit how deep the nodes are nested,
to no less than 256.
