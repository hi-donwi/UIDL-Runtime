# ADR-0013: Reserve prototype keys in paths and guard every state path an action writes

* **Status:** Proposed (2026-12-03)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

A document is data that arrives from outside the host: a server, a tenant, a generator. The binding grammar (`bindings.md`, amended by ADR-0007) says a path segment is "a plain key lookup: any characters except the separator dot". In JavaScript a plain key lookup also reaches the members every object inherits. Three things followed in the reference runtime up to 0.1.18:

1. **A write to `__proto__.x` reached `Object.prototype`.** `{"setState": {"path": "__proto__.x", "value": 1}}` passes the document schema and the semantic validator, and it changed every object on the host page. A data source named `__proto__` did the same through the runner's `$data.<name>` writes.
2. **The `$data` guard covered one field.** ADR-0007 reserves `state.$data` for the runtime, but only `setState.path` was checked. `statusPath`, `errorPath`, `fieldErrorsPath` and `resultPath` of `mutate`, `command` and `download`, and `api.dataSource`, are state paths a document writes too, and they could overwrite the envelope.
3. **Inherited keys selected behaviour.** The runtime recognised action kinds, expression operators and the `$bind`, `$expr` and `$query` markers with the `in` operator, which also sees inherited keys. One key left on `Object.prototype` by any code on the page changed what every document meant.

## Decision

1. **`__proto__`, `constructor` and `prototype` are reserved path segments** in every binding path and every state path. A read through one resolves to `undefined`, as any missing key does. A write through one is refused with `INVALID_STATE` and changes nothing. The rule goes by the name of the segment, not by what it would resolve to, so it is the same for every object and can be the same in every runtime.
2. **A data source name is a path segment** (`data.<name>`, `state.$data.<name>`) and obeys the same rule. A source declared under a reserved name is not fetched, not subscribed to and not exposed.
3. **Every state path an action names is a document write** and is checked before the action writes anything or reaches the host: `setState.path`; `statusPath`, `errorPath`, `fieldErrorsPath` and `resultPath` of `mutate`, `command` and `download`; and `api.dataSource`. A path into `$data`, a path with a reserved segment, or a path that is empty or not a string reports `INVALID_STATE`. The runtime's own writers (the query runner and realtime subscriptions) keep writing `$data` through the store, as ADR-0007 describes.
4. **The shape of a document is read from its own keys.** The kind of an action, the operator of an expression and the `$bind`, `$expr` and `$query` markers count only as own properties.

## Alternatives

| Alternative | Why not |
|---|---|
| Refuse only `__proto__` | It is the only segment that reaches a prototype through today's `setByPath`, because the walk does not descend into functions. That is a property of one implementation of the walk. `constructor.prototype` is the other well-known route, and the three-name rule is the one path libraries (lodash `set`, dot-prop) settled on |
| Resolve only own properties in a read | Stronger, but it changes working documents: `event.target.value` reads an inherited accessor of a DOM element, and a host may put class instances in `session`. The three names close the write path without changing what any other path resolves to |
| Build state from objects without a prototype | Takes the prototype out of the walk, but state is handed to hosts and widgets as ordinary objects, and a `{...state}` copy brings the prototype back. Every boundary would need converting |
| Check paths in the document schema only | A document is also built in code and passed straight to the renderer, and a data source name is a key, which a pattern on a value does not see. The check has to sit where the write happens. Reporting at validation time is a useful addition, not a replacement |
| Leave the `$data` guard on `setState` only | The other fields write the same store, so the envelope stayed writable through five of six doors |

## Consequences

- A document can no longer change objects outside its own state through a path. A refused action is reported by `ActionInterpreter.run` as `INVALID_STATE`, naming the field, before any host handler runs.
- Three key names are unavailable in `state`, `data`, `session`, `route` and `event` paths. A model with a field named `constructor` or `prototype` cannot be bound by that name. No document, template or fixture in this repository uses one.
- A `setState.path` that is empty or not a string now reports `INVALID_STATE`. It used to report `ACTION_FAILED`, or write an empty key.
- `spec/semantics/bindings.md`, `state.md`, `mutations.md` and `actions.md` state the rules. `schema/binding.schema.json` rejects a path with a reserved segment, as the semantic validator does, so a consumer that checks a binding or an expression with the schemas alone refuses it too. Resolution stays total: such a path still resolves, to `undefined`.
- The Flutter, Android and Java runtimes do not refuse the reserved segments yet. Their maps have no prototype, so nothing is exposed there, but a document that writes `state.constructor` behaves differently across runtimes until they adopt the rule. Conformance cases are deferred until then, so the shared suite keeps passing on every runtime.
- The semantic validator reports both when a document is validated. A state path an action may not write is `INVALID_STATE_PATH`, found by the rule the interpreter refuses the action with (`actions/statePaths.ts`), so the two cannot drift apart. A reserved segment in a binding path or in the name of a data source is `RESERVED_PATH_SEGMENT`. The check at the write stays: a document that is built in code may never be validated.
- Follow-up: add `action-exec` conformance cases once the sibling runtimes refuse the same paths.
