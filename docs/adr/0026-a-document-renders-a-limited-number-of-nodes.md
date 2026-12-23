# ADR-0026: A document renders a limited number of nodes

* **Status:** Accepted (2026-12-23)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

A document comes from outside the host: from a server, an editor or a model. The validator holds it to a depth and to a number of nodes, so that a large one does not stop the page. Both are measured on the nodes the document holds.

What it renders is another number. A definition may hold ten instances of a second one, which holds ten of a third, and a repeated node may hold a repeated node. Each level multiplies the ones above it. A document of 45 nodes and 2 KB renders 11,111 nodes with four levels of definitions, and a hundred million with eight. The validator found nothing wrong with either, and a page that renders the second one stops.

The renderer already refused a definition that holds itself, which would never end. It asked whether the instance was anywhere below another one of the same definition. That is also true for a card that a document puts into a card, which ends, and which the renderer left out as a circle.

## Decision

1. **A document renders at most 100,000 nodes** unless the host sets `maxRenderedNodeCount`. The number is the one of `runtime-rust` (ADR-0025).
2. **It is counted before anything renders**, from the document and the data: an instance counts as what it expands to, and a repeated node once per item. The count stops at the limit, so it costs no more than a pass over that many nodes, whatever the document describes. It is made again when the document or the data changes.
3. **A node that a condition hides counts.** The answer then does not depend on the state, and a document does not fail in the middle of a session because somebody opened a tab.
4. **A document over the limit fails as a whole**, with the code `RENDER`: `UIDocumentRenderer` shows its fallback and tells `onError` (ADR-0017), and `renderUIDocument` throws. No part of the document is the one too many, and a page with its end cut off looks complete.
5. **The validator reports it as `NODE_COUNT_EXCEEDED`**, counted the same way over the lists the document holds. It does not know the rows a host will load, so the renderer counts again.
6. **A definition is a circle when its own content holds an instance of it.** What an instance is given, as children or in a slot, belongs to the place where the instance was written, and not to the definition that receives it. `runtime-rust` reads it the same way.
7. **An item of a `repeat` is data.** The node receives it as it is. A row with a `$bind` or an `$expr` in it is not resolved, because whoever wrote the row did not write the document.

## Alternatives

| Alternative | Why not |
|---|---|
| Count while the nodes render | Each node of a mounted document is a component of its own (ADR-0019). React may render one twice or throw a pass away, and a component learns that it is on the page after the work is done. |
| Leave out the nodes over the limit | The page looks complete and is not. |
| Hold the expanded document to `maxNodeCount` | That is 500, a bound for what somebody writes. A list of 200 rows with a card in each is a small document and renders more. |
| Refuse definitions inside definitions | A pattern built from smaller patterns is what definitions are for. |
| Count only what is shown | The limit would depend on the state, and the count would have to resolve every condition again on every write. |

## Consequences

- A document that rendered more than 100,000 nodes now shows the fallback until its host sets a higher limit.
- Counting takes about 0.3 ms for 10,000 nodes and 2 ms for 100,000.
