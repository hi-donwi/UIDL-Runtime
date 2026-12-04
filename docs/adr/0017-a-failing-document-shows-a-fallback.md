# ADR-0017: A document that fails shows a fallback and tells its host

* **Status:** Proposed (2026-12-03)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

A document is data that somebody else wrote: a server, a generator, a model. `UIDocumentRenderer` rendered it with nothing between its widgets and the page of the host. Whatever a widget threw while it rendered went up through the host's tree, and React unmounts a tree in which nothing catches an error. One node took the whole page down.

Such a node needs no bad intent, and it passes the schema and the semantic validator, which do not read the values of props. In a probe of 37 props that were given a value of the wrong kind, 18 made a widget of the runtime throw: a `Button` whose label is bound to an object, a `Text` with a currency code that does not exist, a `DataTable` or a `Select` that got a string where it reads a list. A document of another major version throws as well, by design (`versioning.md`).

The host could not learn of the failure either. The renderer had no hook for one, while `errors.md` asks an implementation to surface a failure with a code and not to swallow it. The same held for a failure that leaves the document on screen: a node the runtime cannot render, and an action that fails when an event runs it. A development build named both in the console, and a production build said nothing.

## Decision

1. **`UIDocumentRenderer` puts an error boundary around the document.** What the document throws while it renders stops there: in a widget of the runtime, in a widget or a custom component of the host, in an effect of one of them, or in the version guard. The page around the document stays.
2. **A fallback takes the place of the whole document.** By default it is one line with `role="alert"`: the runtime message `documentError`, which the catalogs for `en` and `id` hold. It says nothing about the error, because the message of an error is written for a log and not for the person at the screen. `errorFallback` replaces it with a node of the host, or with a function of the report and of `retry`. `null` shows nothing.
3. **`onError` tells the host.** The report holds a `code`, a `message`, the `source` (`"render"`), `fatal` and the thrown value as `cause`. `fatal` is `true`: the fallback has taken the place of the document. The code is the one the error carries when that is a code of the taxonomy (`UNSUPPORTED_VERSION`, `MALFORMED_VERSION`), and `RUNTIME` otherwise: the default `errors.md` gives a rendering pipeline that catches an exception. A code from outside the taxonomy is not passed on as the code of the report. It is still on the `cause`.
4. **A failure is reported once.** The host is told once per failure for as long as it passes a document with the same `id`, and again after a `retry`. What `onError` throws is not passed on, so a logger that fails does not become the next failure.
5. **Another try starts the document over.** `retry` renders the document again, and so does another document object from the host. The document that failed was unmounted, so the state it kept for itself starts from `document.state` again. State in a store of the host stays what the host made it.
6. **`renderUIDocument` is unchanged.** It is one pass inside the render of its caller: what the pass throws is thrown to the caller, and nothing is put around the tree it returns.
7. **A node the runtime cannot render is reported as well.** Nothing is thrown for such a node. It is left out, the rest of the document is shown, and until now only a development build said so, in the console. `onError` is told with `fatal: false`, the `nodeId` and a code of the validation class: `UNSUPPORTED_COMPONENT` for a type the registry does not hold, for a `componentId` without a definition, and for a custom component the host has not registered, whose placeholder is still shown; `DOCUMENT_VALIDATION` for definitions that refer to each other in a circle. The pass only takes note, because a render must not call the host and may be thrown away. The host is told after the commit, once per node for as long as it passes a document with the same `id`, and before the failure when the same pass throws as well. A development build names the node in the console as before.
8. **An action that fails when it runs is reported as well.** `ActionInterpreter.execute`, which an event of a widget calls, reports the failure on the event bus as `action-error`, with the `ActionReport` that `run` returns for it. `UIDocumentRenderer` listens and tells `onError`: `source` is `"action"`, `fatal` is `false`, and `action` is the action the event ran. The code is the one of the failure when the taxonomy holds it (`UNKNOWN_ACTION`, `INVALID_STATE`) and `RUNTIME` otherwise, which covers `ACTION_FAILED`: the code `run` gives an error without one, and not a code of the taxonomy. Every failure is told, because an action runs when somebody acts and not whenever the document renders. What the host's handler rejects in a `mutate`, `command`, `download`, `query` or `api` is not reported here. It has its response on the event bus, the state paths the action names, a snackbar and the `onError` action of the document.
9. **A follow-up is an action of its own.** The `onSuccess` and the `onError` of a `mutate`, `command`, `download` or `query` run through `execute` as well. One that fails is reported as in 8, with the follow-up as the `action` of the report, and the outcome of the action before it stays what it was. Until now a failing `onSuccess` was caught as if the handler had rejected: a write the host had accepted got the status `error`, a second response with `success: false`, an error snackbar and a run of `onError`. A failing `onError` left a rejected promise that nothing handled.

## Alternatives

| Alternative | Why not |
|---|---|
| Leave the boundary to the host | The default is then a page that goes blank, and every host has to know that a document can throw |
| A boundary only when the host passes `onError` or `errorFallback` | The same default. A host that wants the error in a boundary of its own throws `report.cause` from `errorFallback` |
| A boundary around every node, so that the rest of the document stays | One more component per node on every render, before per-node rendering exists to carry it. The boundary around the document is needed either way, for what the pass itself throws. Left to that later work |
| Show the message of the error in the fallback | It names internals to the person at the screen, and it is English whatever the locale |
| Report every failure that is caught | A host that builds its document while it renders, and keeps the report in its state, would render, fail and be told without end |
| Let what `onError` throws go on | React is committing the fallback when `onError` is called. An error there unmounts the page the boundary was put up to keep |
| Fail the document for a type the registry does not hold | Whether such a type fails hard is an open decision of the migration plan (`docs/architecture/migration-plan.md`), and it is not taken here. The node is left out as before. What changes is that a production build says so, in one defined place. A host that wants the hard failure acts on the report, or validates with `strictComponents` before it mounts the document |
| A second callback for what leaves the document on screen | Two hooks to wire for one log. `fatal` tells the two kinds of report apart |
| Tell the host while the pass runs | React refuses an update of the host's state while another component renders, and a pass that is thrown away would report what was never shown |
| Report a rejected `mutate`, `command`, `download`, `query` or `api` through `onError` too | A handler that rejects is an answer of the host's own backend, and the document is written to deal with it: status and error paths, field errors, an `onError` action. Reporting it again would tell the host what the host has just said |
| Thread the id of the node through to the report of an action | `execute` is public and takes an action and the value of the event. The report holds the action the event ran, which names what failed |

## Consequences

- A host that relied on the error reaching a boundary of its own sees the fallback of the runtime instead. It keeps its boundary by throwing `report.cause` from `errorFallback`.
- A document that fails costs its own place on the page and nothing else. All of it is replaced, the parts that would have rendered as well.
- While the fallback is shown, a host that passes a new document object on every render pays one failed render for each render of its own. A host that keeps its document pays nothing.
- On the server React has no error boundaries: `renderToString` throws what the document throws, as before.
- `onError` is told about failures that leave the document on screen as well. A host that answers a failure with a page of its own reads `fatal` first.
- `renderUIDocument` has no host to tell. A node it cannot render is named in a development build only.
- A document that is unmounted is no longer listened to: an action that fails after that is not told to the host.
- Not covered here: a hook of the host for the responses on the event bus (`mutation-response` and the others).
