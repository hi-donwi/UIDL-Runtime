# ADR-0018: Only the latest run of a data source writes

* **Status:** Proposed (2026-12-03)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

`queries.md` (approved in ADR-0008) says: "A superseded run (an `AbortError` from a newer trigger) is not a failure: it settles silently and the newer run's result stands." Up to 0.1.18, `runDataSources` told a superseded run by the shape of its error, and only the renderer aborted anything:

1. **An abort was written as a failure.** A run that the renderer aborted got `status: "error"` unless the adapter rejected it with an `AbortError`. `HttpAdapter` rejects it with `DataError("HTTP request was aborted", "network")`, so every abort showed that error, also when the document was unmounted while a request was out.
2. **The older answer could win.** An answer that arrived after a newer run of the same source was written over the newer one: from an adapter that does not stop on an abort, or one already on its way. A `query` action aborted nothing, so its run and the renderer's both wrote, and whichever answered last stayed.
3. **An `AbortError` that nobody asked for left the source loading.** Nothing else would write it again.
4. **The adapter got the caller's signal.** `InMemoryAdapter` adds a listener to it for every query that has a latency and never removes it, so a signal that lives long collects one per query.

## Decision

1. **A run is one request for one source.** `runDataSources` starts one run for every `$query` entry it runs. Two runs are runs of the same source when they write `$data.<name>` of the same store, whoever starts them: the renderer, a `query` action or a host.
2. **A new run replaces the run of its source that is still waiting.** It aborts the request of that run, and that run writes nothing more, whatever the adapter answers. Runs of other sources, and runs of the same name in another store, are left alone.
3. **A cancelled run is not a failure.** A run whose caller aborts the `signal` it passed writes nothing more, whatever the adapter rejects it with. The run knows whether it was replaced or cancelled; the shape of the error does not decide it. An `AbortError` that nobody asked for is a failure like any other, written as `error` with the code `server`.
4. **A run has its own `AbortController`.** The caller's signal cancels it, and the listener for that is removed when the run ends. The adapter sees only the signal of the run.
5. **A run ends as `success`, `error` or `aborted`, and a replaced run ends as the run that replaced it.** `runDataSources` settles when the run of every source it started has ended. A `query` action answers as the run that ends its source: with the outcome of the newer run when its own was replaced, and not at all when the run is cancelled with no newer run after it, as when the document goes away.
6. **A cancelled run takes back nothing.** The `status: "loading"` it wrote when it started stays until another run of the source ends.

## Alternatives

| Alternative | Why not |
|---|---|
| Keep telling an abort by the shape of the error, and make `HttpAdapter` reject an abort with an `AbortError` | Fixes the HTTP case only. An adapter that answers after an abort still writes over a newer run, and the adapter contract does not say what to reject with |
| Keep the latest run of each source in the renderer | A `query` action and a host write the same paths and would not see it |
| A run number in the envelope (`$data.<name>.run`) | Puts the bookkeeping of the runtime into the model of the document, next to the envelope that `state.md` fixes |
| A replaced `query` action answers at once, with a failure or with nothing | Its source is refreshed by the newer run, and the `onSuccess` of the document would not run, or an error would be shown that is none |

## Consequences

- `$data.<name>` holds the answer to the latest request of the source, and an abort is never shown as an error.
- A host adapter that rejects with an `AbortError` on its own, for example on a timeout of its own, now leaves `status: "error"` instead of `loading`.
- A `query` action whose run is replaced answers later than its own request would have: when the newer run ends.
- The latest runs are kept per store in a `WeakMap`, so a store that is dropped takes them with it. A store reached through two copies of the package is not matched across them.
- Not covered here: which sources the renderer runs again when a query changes.
