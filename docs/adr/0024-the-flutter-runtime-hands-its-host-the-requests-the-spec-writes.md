# ADR-0024: The Flutter runtime hands its host the requests the spec writes

* **Status:** Accepted (2026-12-06)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

The Flutter runtime (`runtime-flutter`) gives its host one callback per outbound action, as parameters of `UidlRenderer`: `onMutate`, `onCommand`, `onQuery`, `onApi`, `onDownload` and the others. Until PR #47 it read several actions in shapes of its own, and not as the spec writes them:

- A `mutate` as the schema writes it (`operation`, `collection`, `id`, `payload`, `transition`, `version`) reached `onMutate(String mutation, Map payload)` with an empty name and its bindings unresolved. `onMutate` reads a `mutation` and a `payload` key. `action.schema.json` does not allow the first: its `mutate` requires `operation` and `collection` and allows no other key. No document in the repository uses that shape.
- `mutate`, `command` and `download` ignored `statusPath`, `errorPath`, `resultPath`, `onSuccess` and `onError`.
- An action without its handler, or one the host failed, did nothing a document or a host could see.

The TypeScript runtime does what `mutations.md` and `actions.md` write. `ActionInterpreter` passes a `MutationRequest` to the host's `mutationHandler`, writes the status, error, field-error and result paths, runs `onSuccess` or `onError` with a response that carries the request, and shows a snackbar. A `mutate` without a handler is refused, and the refusal is reported in the same way as a failure of the host. ADR-0017 adds that an action which itself fails, such as one the runtime does not know, reaches the host's `onError`.

PR #47 made the Flutter runtime read these actions as the spec writes them. It added public names to the package and changed what a failure does, so the shape it chose is recorded here, with what becomes of the old handler.

## Decision

1. **A `mutate` goes to `onMutationRequest` as a `MutationRequest`.** The request holds the six fields of the TypeScript `MutationRequest`, each binding resolved against the event: `operation`, `collection`, `id`, `payload`, `transition` and `version`. `toMap()` gives the map an `onError` action reads as `event.request`. The other actions keep their handlers, now called with the spec's keys: `command` passes its `name` and `payload` to `onCommand`, and `query` runs the `$query` source the document declares for its `target` and passes that query, resolved, to `onQuery`.
2. **A host fails an action by throwing.** Any error will do. To give a failure a code and messages for the fields of a form, the host throws `ActionException(message, code:, fields:)`, which carries what the TypeScript runtime reads from the `code` and `fields` of a thrown error. A host does not return a response with `success: false`.
3. **A failure is reported as the TypeScript runtime reports it.** The action writes `statusPath` (`loading`, then `success` or `error`), `errorPath`, `fieldErrorsPath` for a `mutate`, and `resultPath` when it succeeds. It runs `onSuccess` with the result, or `onError` with a response holding `success: false`, `request`, `error`, `code` and `fields`. The message is shown through `onSnackbar`. An action whose handler is missing, or whose values do not resolve, fails in the same way: the TypeScript runtime treats such a refusal as a failure too.
4. **A failure that nothing can report is thrown.** When the action names no status or error path and no `onError`, and the host passes no `onSnackbar`, the failure is thrown: the host's error as it was thrown, or a refusal as a `UidlException` with the code `RUNTIME` (`UidlErrorCodes.runtime`). It then reaches Flutter's own error handling. The TypeScript runtime does not throw here: it puts the response and the snackbar on its event bus, which its host can listen on (ADR-0017, point 8). `UidlRenderer` has no such bus and no such hook, and `errors.md` asks an implementation to surface a failure, not to swallow it.
5. **A state path is checked before the action runs.** A path that is empty, writes `state.$data`, or names `__proto__`, `constructor` or `prototype` throws `INVALID_STATE` before the action writes anything or calls the host, as ADR-0013 decides for the TypeScript runtime.
6. **The old keys keep working, and `onMutate` is deprecated.** `mutation` and `payload` still go to `onMutate`. `command` with `params`, `showDialog` with `message`, `query` with `params` or `resultPath`, and `api` with `resultPath` or `errorPath` still work. No handler changed its signature. `onMutate` serves only documents the schema rejects, so it is deprecated from this decision. The next change to the Flutter package marks it `@Deprecated` and says so in its changelog. The first release that may break the package's API removes it, along with the other keys the schema does not allow.
7. **The shared conformance cases hold the two runtimes together.** The Flutter suite runs each `action` case under `conformance/` against recording handlers, as well as accepting it. A change that makes the Flutter runtime pass its host something else fails a test.

## Alternatives

| Option | Why not |
|---|---|
| Pass a spec `mutate` to `onMutate`, with the collection as its name | `onMutate` has no place for the operation, the id, the transition or the version: a host could not tell a create from an update. |
| Change `onMutate` to take a `MutationRequest` | Every host that passes `onMutate` stops compiling, in a minor release. A second handler lets each host move when it chooses. |
| One host object that holds every handler, like the TypeScript `ActionContext` | A larger change to the package's API for no behaviour it lacks. A Flutter widget takes its callbacks as parameters. Such an object can still come later, built on the same handlers. |
| Let a host return a response with `success: false` | A second way to fail beside throwing, which the TypeScript runtime does not have. A Dart `Future` fails by throwing. |
| Keep a failure silent when nothing in the document reports it | The behaviour before PR #47: a missing handler or a failing backend changed nothing on screen and wrote nothing to the log. |
| Give `UidlRenderer` an `onError` for action failures now, as ADR-0017 does for React | A new host hook with decisions of its own: what is fatal, when it is called, and how often. It is left to its own change. When it comes, a failure that nothing reports goes there and is no longer thrown. |

## Consequences

- A document that validates against the schema behaves the same in both runtimes when its `mutate`, `command`, `download` or `query` fails, apart from point 4.
- A host that passed `onMutate` for documents written to the schema received an empty name before. It now passes `onMutationRequest` to receive them. A host that passed `onMutate` for the old shape is unchanged until the release that removes it.
- A host that passed no handler for an action its documents run now sees the refusal, in the document's paths and snackbar or thrown. It saw nothing before.
- A host that wants such failures shown and not thrown passes `onSnackbar`, or its documents name a status or error path or an `onError`.
- `MutationRequest`, `ActionException`, `MutationRequestHandler` and `UidlErrorCodes.runtime` are public names of the Flutter package from its next release.
