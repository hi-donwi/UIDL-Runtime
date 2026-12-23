# ADR-0028: A state path may start with its scope

* **Status:** Accepted (2026-12-23)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

An action names the place in the state that it writes: `setState.path`, the `statusPath`, `errorPath`, `fieldErrorsPath` and `resultPath` of `mutate`, `command` and `download`, and `api.dataSource`. A binding names the place it reads, and starts with a scope: `state.form.status`.

The specification wrote the first like the second. The grammar of `actions.md` has `"path": "<state.<dotted>>"`, `mutations.md` says that `setState` writes `state.<path>`, and the example in `events.md` writes `"path": "state.input"`. The runtimes did not agree with it, nor with one another:

- React, Rust and Android took the whole text for a path below the state. `state.input` wrote `{"state": {"input": ...}}`, which a binding reads as `state.state.input`. The field bound to `state.input` did not change, and nothing was reported.
- Flutter dropped the scope and wrote `input`.

The same three runtimes already read `state.$data` as `$data` where they guard the envelope of the queries (ADR-0013), so one path meant two places within one runtime. Every template and every generator of this repository writes the path without its scope, which works everywhere, and no shared case had the other form.

## Decision

1. **A state path of an action may start with `state.`**, which is its scope and not a key. `state.form.status` and `form.status` are one place.
2. **One scope is dropped, not every one.** `state.state.x` is the place `state.x` below the state, which is how a document reaches a key that is itself named `state`.
3. **`state.` with nothing behind it is an empty path** and is refused with `INVALID_STATE`, as an empty path is (ADR-0013).
4. **The rule holds for the paths of actions**, on every runtime. What a host writes through the store (`DocumentStateStore.setState` in the reference runtime) stays a path below the state.

## Alternatives

| Alternative | Why not |
|---|---|
| Refuse a path that starts with `state.` | The specification told authors to write it, and its own example does. A document written by the book would fail |
| Allow only the path without a scope and correct the specification | The same, and it leaves the mistake silent on the runtimes until each of them refuses the path |
| Require the scope | Every template, generator and document in use leaves it out |
| Report it in the validator only | A document that is built in code may never be validated, and Flutter would still differ |

## Consequences

- A document that follows the example of the specification works on every runtime.
- A document that has a key named `state` in its state, and writes it as `state.x`, now writes `x`. It writes `state.state.x` instead, which is also how its bindings read it. No document, template or fixture of this repository has such a key.
- The shared suite has a case for the scope and one for the scope alone.
