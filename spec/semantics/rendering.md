# Rendering — which nodes a document shows

*Status: **Approved** for spec 1.x. ADR: `docs/adr/0027-every-runtime-shows-the-same-nodes.md`,
`docs/adr/0029-a-component-takes-parameters.md`.
Reference: `packages/core/src/renderer/`. Cases: `conformance/cases/render/`,
`conformance/cases/event/`.*

How a widget looks belongs to the runtime that draws it. Which nodes are shown, in which order,
with which ids and which props, belongs to the document, and is the same on every runtime.

## Order of the steps

For each node, from the root down:

1. **Definition.** A node with a `componentId` becomes an instance of that definition, with the
   arguments it gives for the parameters of the definition.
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

## Parameters

A definition says in `params` what its instances can give. An instance gives it in `args`. The
content of the definition reads it as `param.<name>`, or as `param.<name>.<path>` for something
inside it.

```json
{
  "definitions": {
    "field": {
      "id": "field", "type": "Column",
      "params": {
        "label": { "type": "string", "required": true },
        "value": { "type": "string", "default": "None" },
        "onEdit": { "type": "action" }
      },
      "children": [
        { "id": "label", "type": "Text", "props": { "value": { "$bind": "param.label" } } },
        { "id": "value", "type": "Text", "props": { "value": { "$bind": "param.value" } } },
        { "id": "edit", "type": "Button", "events": { "onClick": { "$bind": "param.onEdit" } } }
      ]
    }
  },
  "root": {
    "id": "city", "type": "Column", "componentId": "field",
    "args": {
      "label": "City",
      "value": { "$bind": "state.address.city" },
      "onEdit": { "setState": { "path": "editing", "value": "city" } }
    }
  }
}
```

The type of a parameter is `string`, `number`, `boolean`, `array`, `object` or `action`. A type, an
`enum` and `required` are for the validator and for tools. A runtime does not convert or refuse an
argument because of them, with one exception: `action` decides how the argument is read.

### The value of a parameter

1. An argument that is a `$bind` or an `$expr` gets its value in the place where the instance was
   written, as a prop does. Such an argument is **computed**.
2. Any other argument is taken as it is written, also when something inside it looks like a binding.
   Such an argument is **written**.
3. When there is no argument, or it is null, or its value is null or undefined, the `default` of the
   parameter is taken as it is written. Without a `default` the parameter holds **nothing**.
4. An instance that has a `repeat` of its own gives arguments for each item, which can read the row
   and the index. Its own condition is evaluated once before that (step 2), when there is no row.
   A `repeat` on the root of the definition changes nothing about the arguments.

An instance stands in one place and its content in another. `param` in the content is always the one
of the definition the content was written in: what an instance inside a definition is given, as an
argument, a child or a slot, reads the parameters of that outer definition. Outside of a definition
there is no `param`, and a binding to it is undefined (`bindings.md`).

### Where a parameter is read

| Place in the content | What it gets | When the parameter holds nothing |
|---|---|---|
| A whole prop: `"value": {"$bind": "param.x"}` | The value | The prop is as if it was not written |
| A whole argument of another instance | The value, or the actions | The argument is as if it was not written |
| `param.x` as an operand, or as the `over` of an aggregation, in the `$expr` of a prop or an argument, or in `visibility.condition` | The value | Null; an aggregation has no rows |
| `repeat.dataSource`: `{"$bind": "param.x"}` | The rows, or the name of a data source | The node is shown once |
| An event, an item of a list of actions, or a single action | All actions of a parameter of the type `action` | No action |
| A field of an action | See `actions.md` | See `actions.md` |

Everywhere else `param` is not read: not in `style` (a variant changes that), not in an `id` or a
`type`, and not somewhere inside a prop or an argument that is no `$expr`, because a value there is
passed on as it is written.

**Data stays data.** What a parameter holds is never read again as a binding, an expression, an
action or a state path, unless the document itself wrote it. A row whose text is
`{"$bind": "state.secret"}` shows that object.

### Actions as an argument

A parameter of the type `action` holds one action or a list of them, and only what the document
writes: a `$bind` or an `$expr` as its argument gives nothing. The one exception is
`{"$bind": "param.y"}` in the content of a definition, which passes on the actions of the outer
definition. In a list, the actions of a parameter take its place, in their order. The actions of an
instance keep the place where they were written: a `param` in them is the one of that place.

## Variants

`variants` says what a choice changes besides the values that read the parameter. It names a
parameter, then a choice of it, then a node of the content by its `id`, then the changes:

```json
"params": { "tone": { "type": "string", "enum": ["calm", "loud"], "default": "calm" } },
"variants": {
  "tone": { "loud": { "badge": { "style": { "fontWeight": "bold" } } } }
}
```

- The choice is the value of the parameter: a string, or `true` or `false` for a boolean. A value
  that names no choice changes nothing, nor does a parameter that holds nothing.
- `props`, `style` and `args` of a change are merged key by key over those of the node.
  `visibility` and `themeRef` replace those of the node. Nothing else can change.
- The changes are applied in the order in which `variants` writes them, and before the parameters
  are read, so a change can read `param` where the node could.
- What the instance itself says (`props`, `style`, ...) comes on top of the changes to the root.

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

The actions that components are given are limited too, because a component can hand on twice what it
was given. In one pass, the JSON values of each argument of actions count, and count again in every
place that reads the parameter. A document over 1,000,000 of them, or with an action nested deeper
than 512 levels among them, fails as a whole with the code `RENDER`.
