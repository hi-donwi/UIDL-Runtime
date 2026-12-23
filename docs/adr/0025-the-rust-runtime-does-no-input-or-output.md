# ADR-0025: The Rust runtime does no input or output

* **Status:** Accepted (2026-12-23)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

UIDL has runtimes for React, Android and Flutter. Each belongs to one user interface toolkit and one way to run asynchronous work: React and promises, Compose and coroutines, Flutter and futures. A Rust program has neither in common with the next one. Its toolkit may be egui, iced, Slint, Dioxus, Leptos or GTK, or it may be a server that renders for a client. Its async runtime may be Tokio, another one, or none.

A runtime that chose one of each would serve a small part of the programs that could use it, and would bring its dependencies to all of them.

## Decision

1. **`runtime-rust` is the behaviour of a document without a toolkit.** `Runtime::render` gives a tree of `RenderedNode`: definitions expanded, bindings and expressions resolved, hidden nodes gone, repeated nodes multiplied. It borrows from the document and the state. The host draws it, or sends it as JSON.
2. **It does no input or output.** An action that needs the outside gives an `Effect::Request` with a `Pending`. The host does what is asked, in its own time and with its own libraries, and passes the answer to `Runtime::settle`, which writes the paths of the action and runs `onSuccess` or `onError`. The crate has no async function, no thread, no clock and no callback.
3. **Everything that reaches the outside is off until the host turns it on**, as in the other runtimes. The host name of an `api` action is checked by the runtime. An address with a user name, a backslash, a space or a control character is refused, because two programs can read such an address as two different hosts.
4. **A pass has a limit of nodes and of depth.** `render` fails with `RENDER` over the limit. The host sets the number of nodes.
5. **A failure has the codes of `errors.md`.** A node that cannot be shown is left out and listed with its code, and the rest is shown. A failing action stops its sequence and is reported in the `Report`.
6. **`serde_json` is the only dependency.** A document, the state and the answers are `serde_json::Value`, which the host has already.
7. **The shared cases hold it together with the other runtimes.** Its test runs every active case of `conformance/cases/`, and fails when a case is added that it does not run.

## Alternatives

| Option | Why not |
|---|---|
| Compile the TypeScript runtime to run inside a Rust program | It brings a JavaScript engine to every program, and React has nothing to draw on there. |
| Widgets for one toolkit in the same crate | It serves one toolkit. A crate for a toolkit can be built on this one. |
| Handlers, as `onMutationRequest` in Flutter (ADR-0024) | A handler has to return a future or block, so the crate would choose for the host. It would also hold the document while it runs, which Rust does not allow without a lock. |
| A trait with async methods | The same choice, and a program without an async runtime could not use it. |
| Types for each widget | The set of props is open: a host adds widgets, and a document of a later 1.x may hold props this version does not know. |

## Consequences

- A host writes the loop between `run`, its requests and `settle`. The README shows it in a few lines.
- The runtime can be tested without a network, a clock or an async runtime.
- The semantic checks of a document stay in the npm package (`npx uidl-validate`). The crate checks the shape, the version and what it needs to run safely.
- The crate is not published. Its first release to crates.io is a change of its own.
