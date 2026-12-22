# ADR-0018: A data source runs again when its query changes, and only its latest run writes

* **Status:** Accepted (2026-12-04)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

`queries.md` (approved in ADR-0008) says that the renderer runs a `$query` again when its resolved query changes, diffing per name, and that "a superseded run (an `AbortError` from a newer trigger) is not a failure: it settles silently and the newer run's result stands." Up to 0.1.18, `runDataSources` told a superseded run by the shape of its error, only the renderer aborted anything, and the renderer ran more than the spec asks:

1. **An abort was written as a failure.** A run that the renderer aborted got `status: "error"` unless the adapter rejected it with an `AbortError`. `HttpAdapter` rejects it with `DataError("HTTP request was aborted", "network")`, so every abort showed that error, also when the document was unmounted while a request was out.
2. **The older answer could win.** An answer that arrived after a newer run of the same source was written over the newer one: from an adapter that does not stop on an abort, or one already on its way. A `query` action aborted nothing, so its run and the renderer's both wrote, and whichever answered last stayed.
3. **An `AbortError` that nobody asked for left the source loading.** Nothing else would write it again.
4. **The adapter got the caller's signal.** `InMemoryAdapter` adds a listener to it for every query that has a latency and never removes it, so a signal that lives long collects one per query.
5. **The renderer fetched every source when one query changed.** `UIDocumentRenderer` compared the resolved queries per name, but when one differed it aborted the requests of every source and fetched them all again.
6. **A new object was taken for a change.** The renderer started over for a new `session` or `dataSources` object, even one that held the same: it aborted every request and fetched every source again. A host that renders again on every write of the store, and passes `session={{ ... }}` written in place, fetched without end: every fetch writes `loading`, the host renders, and the new object starts the next fetch. A test counts 93 requests where 3 are needed.

## Decision

1. **A run is one request for one source.** `runDataSources` starts one run for every `$query` entry it runs. Two runs are runs of the same source when they write `$data.<name>` of the same store, whoever starts them: the renderer, a `query` action or a host.
2. **A new run replaces the run of its source that is still waiting.** It aborts the request of that run, and that run writes nothing more, whatever the adapter answers. Runs of other sources, and runs of the same name in another store, are left alone.
3. **A cancelled run is not a failure.** A run whose caller aborts the `signal` it passed writes nothing more, whatever the adapter rejects it with. The run knows whether it was replaced or cancelled; the shape of the error does not decide it. An `AbortError` that nobody asked for is a failure like any other, written as `error` with the code `server`.
4. **A run has its own `AbortController`.** The caller's signal cancels it, and the listener for that is removed when the run ends. The adapter sees only the signal of the run.
5. **A run ends as `success`, `error` or `aborted`, and a replaced run ends as the run that replaced it.** `runDataSources` settles when the run of every source it started has ended. A `query` action answers as the run that ends its source: with the outcome of the newer run when its own was replaced, and not at all when the run is cancelled with no newer run after it, as when the document goes away.
6. **A cancelled run takes back nothing.** The `status: "loading"` it wrote when it started stays until another run of the source ends.
7. **The renderer fetches a source again when its resolved query changes, and only that source.** It resolves the query of every source after every write of the store and whenever the host passes another `session` or `dataSources`, and runs the sources whose resolved query differs from the one it last fetched. A new object that holds the same is no change, and a change of the session that no query reads fetches nothing. A new adapter, a new store and a new `dataRefreshToken` cancel the runs the renderer started and fetch every source again; unmounting cancels them.

## Alternatives

| Alternative | Why not |
|---|---|
| Keep telling an abort by the shape of the error, and make `HttpAdapter` reject an abort with an `AbortError` | Fixes the HTTP case only. An adapter that answers after an abort still writes over a newer run, and the adapter contract does not say what to reject with |
| Keep the latest run of each source in the renderer | A `query` action and a host write the same paths and would not see it |
| A run number in the envelope (`$data.<name>.run`) | Puts the bookkeeping of the runtime into the model of the document, next to the envelope that `state.md` fixes |
| A replaced `query` action answers at once, with a failure or with nothing | Its source is refreshed by the newer run, and the `onSuccess` of the document would not run, or an error would be shown that is none |
| Fetch every source again when the session changes, as a precaution | A session can change on every render of the host. A query that reads the session is fetched again when it does; data that depends on the session in another way, such as the headers of the adapter, comes with another adapter or a new `dataRefreshToken` |
| Compare the `session` and `dataSources` objects by their content | The resolved queries are what the requests are made of, and they are compared already. A session can hold values that cannot be serialized |

## Consequences

- `$data.<name>` holds the answer to the latest request of the source, and an abort is never shown as an error.
- A host adapter that rejects with an `AbortError` on its own, for example on a timeout of its own, now leaves `status: "error"` instead of `loading`.
- A `query` action whose run is replaced answers later than its own request would have: when the newer run ends.
- The latest runs are kept per store in a `WeakMap`, so a store that is dropped takes them with it. A store reached through two copies of the package is not matched across them.
- A host may write `session={{ ... }}` and `dataSources={{ ... }}` in place, and render on every write of the store.
- A host whose data depends on the session in a way no query shows, for example through who is signed in, no longer gets a fetch from a new session object. It passes another adapter or a new `dataRefreshToken` when that changes.
- Not covered here: the realtime subscriptions of `DataAdapter.subscribe`, which the renderer still makes again for every new `session` or `dataSources` object.
  *Amended 2026-12-22:* they follow point 7 now. A source is subscribed to with its resolved query, and again only when that changes. A new adapter and a new store subscribe to every source again; a new `dataRefreshToken` does not, because hosts raise it for every change notification and each would reconnect every feed. A host whose feed depends on who is signed in passes another adapter when that changes.
