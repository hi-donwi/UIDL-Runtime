# ADR-0027: Every runtime shows the same nodes

* **Status:** Accepted (2026-12-23)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

A document is written once and shown by five programs: React, Android, Flutter, Rust and whatever a host builds on them. The specification says how an expression evaluates, how an action runs and where state lives. It did not say which nodes a document shows. Each runtime answered that on its own.

One shared conformance case rendered a document: a text in a column. Every runtime passed it, and they differed in nearly everything else:

- Android showed the hidden nodes, drew a repeated node once, and knew neither definitions nor slots.
- Flutter had no definitions and no slots. It put the items of a repeat into a column of their own, also inside a row, gave them ids of another form, and read the row under another name than the one the schema has. It read the state from `initialState`, which the schema does not allow, and not from `state`.
- Neither handed a table the rows of its data source.
- Both took an empty list for false, where `expressions.md` asks for `Boolean(value)`.

A document that worked in the browser showed something else on a phone, and every test was green.

## Decision

1. **`spec/semantics/rendering.md` says which nodes a document shows**: the order of the steps, visibility, definitions, repeats, slots, ids, props and limits. It describes what the React and Rust runtimes did, so no document that renders there changes.
2. **The shared cases are the contract.** A case of the class `render` lists the nodes that are shown, with id, type, order and the props it is about. Thirteen of them cover the rules, and every runtime runs them all.
3. **Android and Flutter follow the specification.** Each has the rules in one place, apart from drawing: `NodeRules` on Android, `renderNodes` on Flutter. The Flutter one is plain Dart and returns a tree of `RenderedNode`, as the Rust runtime does.
4. **Drawing stays with the runtime.** Flutter lays out the items of a repeat as siblings in a row, a column, a wrap, a stack, a list and a grid. A widget that is no layout gets them as one column.
5. **What earlier versions of the Flutter runtime read is still read**: `initialState`, `components`, `repeat.as`, `repeat.index`, and the row outside of `local`. The names of the schema come first.
6. **A Flutter host that passes something new is obeyed**, by the rule of ADR-0015: another `id` or other initial state starts over; the same document, also as an equal copy, keeps its state and takes the new rows, session and handlers.

## Alternatives

| Alternative | Why not |
|---|---|
| Compare what is on the screen | A browser, a phone and a terminal draw differently, and should. |
| Generate the four implementations from one source | Each is a few hundred lines in the language of its platform. The generator would be larger than what it writes. |
| Run the Rust runtime below the others | It would settle the question, and put a native library into every web page and app. A host that wants this can do it (ADR-0025). |
| Keep the ids Flutter had | A test, an analytics event or a deep link that names a node would need a name for each platform. |

## Consequences

- On Flutter an item of a repeat has the id `<id>-repeat-<index>`. It was `<id>_<index>`.
- A condition over an empty list is true on Android and Flutter, as it was in React and Rust. A document that asks whether there are rows compares a count.
- On Android a document that names an unknown definition or type fails, unless the host passes `onFailure`.
- A new rule about nodes needs a case, and the case needs every runtime.
