# ADR-0017: A document that fails shows a fallback and tells its host

* **Status:** Proposed (2026-12-03)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

A document is data that somebody else wrote: a server, a generator, a model. `UIDocumentRenderer` rendered it with nothing between its widgets and the page of the host. Whatever a widget threw while it rendered went up through the host's tree, and React unmounts a tree in which nothing catches an error. One node took the whole page down.

Such a node needs no bad intent, and it passes the schema and the semantic validator, which do not read the values of props. In a probe of 37 props that were given a value of the wrong kind, 18 made a widget of the runtime throw: a `Button` whose label is bound to an object, a `Text` with a currency code that does not exist, a `DataTable` or a `Select` that got a string where it reads a list. A document of another major version throws as well, by design (`versioning.md`).

The host could not learn of the failure either. The renderer had no hook for one, while `errors.md` asks an implementation to surface a failure with a code and not to swallow it.

## Decision

1. **`UIDocumentRenderer` puts an error boundary around the document.** What the document throws while it renders stops there: in a widget of the runtime, in a widget or a custom component of the host, in an effect of one of them, or in the version guard. The page around the document stays.
2. **A fallback takes the place of the whole document.** By default it is one line with `role="alert"`: the runtime message `documentError`, which the catalogs for `en` and `id` hold. It says nothing about the error, because the message of an error is written for a log and not for the person at the screen. `errorFallback` replaces it with a node of the host, or with a function of the report and of `retry`. `null` shows nothing.
3. **`onError` tells the host.** The report holds a `code`, a `message`, the `source` (`"render"`) and the thrown value as `cause`. The code is the one the error carries when that is a code of the taxonomy (`UNSUPPORTED_VERSION`, `MALFORMED_VERSION`), and `RUNTIME` otherwise: the default `errors.md` gives a rendering pipeline that catches an exception. A code from outside the taxonomy is not passed on as the code of the report. It is still on the `cause`.
4. **A failure is reported once.** The host is told once per failure for as long as it passes a document with the same `id`, and again after a `retry`. What `onError` throws is not passed on, so a logger that fails does not become the next failure.
5. **Another try starts the document over.** `retry` renders the document again, and so does another document object from the host. The document that failed was unmounted, so the state it kept for itself starts from `document.state` again. State in a store of the host stays what the host made it.
6. **`renderUIDocument` is unchanged.** It is one pass inside the render of its caller: what the pass throws is thrown to the caller, and nothing is put around the tree it returns.

## Alternatives

| Alternative | Why not |
|---|---|
| Leave the boundary to the host | The default is then a page that goes blank, and every host has to know that a document can throw |
| A boundary only when the host passes `onError` or `errorFallback` | The same default. A host that wants the error in a boundary of its own throws `report.cause` from `errorFallback` |
| A boundary around every node, so that the rest of the document stays | One more component per node on every render, before per-node rendering exists to carry it. The boundary around the document is needed either way, for what the pass itself throws. Left to that later work |
| Show the message of the error in the fallback | It names internals to the person at the screen, and it is English whatever the locale |
| Report every failure that is caught | A host that builds its document while it renders, and keeps the report in its state, would render, fail and be told without end |
| Let what `onError` throws go on | React is committing the fallback when `onError` is called. An error there unmounts the page the boundary was put up to keep |

## Consequences

- A host that relied on the error reaching a boundary of its own sees the fallback of the runtime instead. It keeps its boundary by throwing `report.cause` from `errorFallback`.
- A document that fails costs its own place on the page and nothing else. All of it is replaced, the parts that would have rendered as well.
- While the fallback is shown, a host that passes a new document object on every render pays one failed render for each render of its own. A host that keeps its document pays nothing.
- On the server React has no error boundaries: `renderToString` throws what the document throws, as before.
- Not covered here: a node the runtime cannot render at all, which is skipped and named in a development build only, and an action that fails when it runs. Both follow.
