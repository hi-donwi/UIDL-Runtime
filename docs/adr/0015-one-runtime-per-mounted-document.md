# ADR-0015: A mounted document keeps one event bus, one interpreter and its own state

* **Status:** Proposed (2026-12-03)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

`lifecycle.md` gives a screen five phases. Instantiate initializes `state` from the document. The screen's event wiring lasts until teardown, and an asynchronous action "is never interrupted with partial state". Up to 0.1.18 the web reference runtime did not keep to that in four ways:

1. **Feedback of an action that outlives a render was lost.** `UIDocumentRenderer` built a new event bus and a new `ActionInterpreter` whenever the state store changed, and moved its dialog and snackbar listeners to the new bus. A `mutate` that writes `statusPath: "loading"` changes the store before it calls the host. When the host answered, the interpreter that ran the action emitted on a bus that had no listeners left. The `onSuccess` snackbar, the `onSuccess` dialog and the failure message never appeared. Any other state change while the host was working had the same effect.
2. **Limits were counted per render.** The number of `api` calls in flight lives in the interpreter, so `apiMaxConcurrentCalls` started from zero after every state change.
3. **Writes during mount were lost.** The component subscribed to the store and to its bus in mount effects. React runs the effects of children first, so a write or a snackbar from a host component's mount effect arrived before anyone listened. A click that came before the first effect ran had the same fate.
4. **A document mounted without a host store had no state it could change.** `setState` did nothing, `$query` data sources did not run, and an input bound to `state` could not be typed into. The README mounts a document exactly this way.

## Decision

1. **One event bus per mount.** It is made with the first render and its listeners are attached then, not in an effect. They deliver to the handlers of the latest commit. They stop delivering when the component is unmounted (`lifecycle.md`, phase 5): an action that settles later still writes to its store, but it does not show feedback or call `onRouteChange`.
2. **One interpreter per mount and state store.** `ActionInterpreter.updateContext` replaces the host's side of the context after every commit: session, data, handlers, data sources and `api` limits. The bus and the store are fixed at construction. When the host passes another store, the component makes a new interpreter on the same bus. An action that started on the old store writes its result there, and its feedback still shows.
3. **The store is read through `useSyncExternalStore`.** React compares the store with what was rendered when the subscription starts, which closes the mount window. `DocumentStateStore.getValue()` without a path must return the same object until the next write; `createDocumentState` does.
4. **A document mounted without a host store gets a store of its own**, initialized from `document.state`. It is replaced when the host passes a document with another `id` or with other initial `state`; the same document passed again, as the same object or as an equal copy, keeps its state. The `document` object is not changed by its own actions (ADR-0016), so mounting it a second time starts from the same state. When the host begins to pass a store, the document's own store is dropped; when the host stops again, the document starts from `document.state`.
5. **A document starts over when the host mounts it again with another `key`.** A new `document` object alone does not reset the event bus or the interpreter.
6. `renderUIDocument` and `createRenderContext` are unchanged: one pass, a new bus and a new interpreter per call, and no store unless the host passes one.

## Alternatives

| Alternative | Why not |
|---|---|
| Keep a bus per render and subscribe in a layout effect | Closes part of the mount window only. An action that awaits the host still holds the bus of the render that started it |
| Give the interpreter a function that returns the current context | The constructor is public and takes a plain object. A second way to build an interpreter is a larger change than one additive method |
| One interpreter per mount with a store that can be replaced | An action that started on one store would write its result into the next one |
| Keep delivering after unmount | An `onSuccess` `navigate` would move the host to another route after the user has left the screen. `lifecycle.md` says teardown releases the wiring |
| A version counter and a catch-up check instead of `useSyncExternalStore` | Works while one component reads the store. Rendering each node on its own (planned) adds readers, and React's own mechanism also keeps them consistent in concurrent rendering |
| Keep the own store for the whole mount, whatever document arrives | A host that updates the screen by passing a new document with new `state` would keep seeing the old state |
| Replace the own store whenever the `document` object changes | A host that builds the document during render would lose the state on every render of its own |
| Reset the bus and the interpreter when `document` changes | A host that re-sends the same document would lose the feedback of an action that is still running, which is the fault this decision removes |

## Consequences

- Feedback reaches the screen whenever the action settles while the document is mounted, and `api` limits hold across renders.
- A document is interactive without a `stateStore` from the host. A host that passes a store sees no change in who owns the state.
- A host handler, session or data source that changes takes effect with the commit that carries it. A child that runs an action in a layout effect of that same commit still sees the previous values.
- `onRouteChange` is no longer called for an action that settles after unmount. A host that relied on it has to keep the document mounted until the action is done.
- A store whose `getValue()` returns a new object on every call makes React report a snapshot that is not cached. The contract is stated on `DocumentStateStore`.
- Inside an action, `data.<source>` is the value of the latest commit, while `state.$data.<source>` is read from the store at that moment. An `onSuccess` of a `query` that needs the new rows reads `state.$data.<source>.rows` or the event value.
- Not covered: reporting an error that an `onSuccess` or `onError` action throws, and a host hook for the responses on the bus. Both belong to the error-reporting work.
