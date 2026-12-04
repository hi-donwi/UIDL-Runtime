# ADR-0019: A mounted document renders a node again only when what it shows changes

* **Status:** Accepted (2026-12-04)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

`UIDocumentRenderer` listened to the whole state store and rendered the whole document on every write. Every node was resolved again and made a new element with new props and new event handlers, and no node was memoized. React then compared every element of the document and wrote the attributes of every form control again.

The cost of a write therefore grew with the size of the document, and a write that no node reads cost as much as one that every node reads. A CPU profile of the writes alone in a compiled form of 300 fields (1,209 nodes, in jsdom) put about a third of the time in react-dom, a sixth in the node renderer and a fifth in jsdom, most of it writing the attributes of form controls that had not changed.

ADR-0016 makes the identity of a value say whether it changed: a write replaces the objects along its path and keeps every other value as the object it was. ADR-0015 keeps one interpreter for as long as a document is mounted, so the handlers of a node can be kept as well.

## Decision

1. **Under `UIDocumentRenderer`, every node is a component of its own** (`renderer/DocumentNode.tsx`), memoized on its node, its `local` scope and the definitions it was expanded from. `renderUIDocument` stays a single pass (`renderNode`). Both go through the same three steps: `planNode` (what a node is: its widget and its theme variant), `viewOf` (what it shows for a state) and `renderView` (its element).
2. **A node whose view can change with the state listens to the store itself**, through `useSyncExternalStore`. That is a node with a binding or an expression among its props, a visibility condition, a `dataSource` by name, a `repeat` over a named source, or a custom component, which receives `state`, `session` and `data` whole. Any other node does not listen.
3. **On a write, a listening node works out its view again and renders again only when the view is another one**: it is shown where it was hidden or the other way round, its `repeat` has another list, or one of its props is another value (`Object.is`, prop by prop). A custom component renders again when the state, the session or the data is another object, which is on every write, as before.
4. **The event handlers of a node are made once** for its node and the interpreter. An item of a `repeat` renders again only when its item or its index changes.
5. **What every node reads besides the state is one object** (`LiveDocument`: the store, the `data` scope, the theme, the session, the interpreter, the registry, the definitions and the custom components). It is made again only when one of these is another object or the document has another `id`, and a new one renders every node. The `id` is there for `onError`, which is told about each node that cannot be rendered once per document `id`: a host that passes another document with the same nodes is told about them again, as before.
6. **The `data` scope is one object per state**, and the same object across writes that change no data source. A `$query` source whose rows have not landed keeps the same empty list.
7. **The theme's CSS variables go under the style of the root's element**, as before, whenever the root renders.
8. **The document component still listens to the whole store**, so that the action context holds the data of now. It renders one element per write, and React skips the nodes below it whose view did not change.
9. **A node that cannot be rendered is told to `onError` after that node commits** (`RenderFindings.flush`), not only after the document commits. A node can render without its document: in a React 18 legacy root, the first listener of the store renders before the others are told, and the next pass of the document would drop what the node noted. Checked against React 18.3.1 outside the test suite, which runs on React 19: without `flush`, a node of an unknown type that a write brings on screen in a root of `ReactDOM.render` is never told, while in a root of `createRoot` it is told either way.

## Alternatives

| Alternative | Why not |
|---|---|
| `React.memo` on every widget, with one pass over the tree as before | The pass still resolves every node and makes new props and handlers, so the memo compares unequal props every time |
| Record the state paths each node reads and notify by path | Needs an analysis of every binding and expression, and an expression can read any path. Comparing views gets the same result for one view per listening node and write |
| A selector library on top of the store | The store already hands out a stable snapshot, and `useSyncExternalStore` is React's own way to read one |
| Compare views deeply | As costly as rendering for large props such as the rows of a table. ADR-0016 makes identity enough |
| Render the long lists of a document in windows | Another problem: it bounds the nodes on screen, not the work of a write. Taken up for `DataTable` on its own |

## Consequences

- A write costs one view per listening node and a render of the nodes whose view changed, instead of a render of every node. In a compiled form of 100 fields (409 nodes, in jsdom), a keystroke renders about 17 times as fast, in one of 300 fields (1,209 nodes) about 23 times, and a write that no node reads about 40 times. These are medians of five alternating process pairs on a shared machine, so ratios only; the last one ranged from 28 to 49.
- **Identity is the contract.** A node or a definition changed in place is not rendered again, because its component sees the same object: a host changes the document by passing another one, as it already changes a theme by passing another theme object. The same holds for `session`, `dataSources`, `registry`, `customComponents` and `messages`. A host that passes a new one of these on every render of its own renders every node every time: correct, without the gain.
- A widget registered after the document mounted, in the registry the host passed or in the default one, is not used by the nodes already rendered until they render again for another reason, such as another `registry` object. Before, the next write picked it up. A host registers its widgets before it mounts a document.
- An expression that makes a new object or list each time it is evaluated renders its node on every write, as before.
- What a development build says about the props of a node is said when the node renders: once per change of its view, no longer once per write.
- A custom component still renders on every write, because it is handed the whole state.
- `renderUIDocument` renders as before.
