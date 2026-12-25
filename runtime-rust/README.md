# uidl-runtime for Rust

Read, resolve and run [UIDL](https://github.com/hi-donwi/UIDL-Runtime) documents in Rust. A UIDL
document describes a screen as JSON: its widgets, state, data sources and actions. This crate does
what the document says and leaves two things to you: drawing the widgets and reaching the outside
world.

It passes the same 139 conformance cases as the TypeScript, Android and Flutter runtimes.

- **Any user interface.** `render` gives a plain tree of widgets with their props resolved. Draw it
  with egui, iced, Slint, Dioxus, Leptos or GTK, or send it to a client as JSON.
- **Any async runtime, or none.** The crate opens no connection, reads no file and starts no thread.
  It tells you what the document asks for, and you give it the answer.
- **Safe with documents you did not write.** Mutations, commands, downloads, queries and HTTP calls
  are off until you turn them on. The depth and the number of nodes of a document are limited. The
  crate has no `unsafe` code.
- **One dependency**, `serde_json`.

## Install

The crate is not on crates.io yet. Use it from the repository, at a commit you choose:

```toml
[dependencies]
uidl-runtime = { git = "https://github.com/hi-donwi/UIDL-Runtime", rev = "<commit>" }
serde_json = "1"
```

It needs Rust 1.85 or later.

## Use

```rust
use serde_json::json;
use uidl_runtime::{Document, Effect, Host, Request, Runtime};

let document = Document::parse(r#"{
    "version": "1.0", "id": "counter", "name": "Counter",
    "state": {"count": 0},
    "root": {"id": "root", "type": "Column", "children": [
        {"id": "total", "type": "Text", "props": {"value": {"$bind": "state.count"}}},
        {"id": "add", "type": "Button", "props": {"label": "Add"}, "events": {"onClick": [
            {"setState": {"path": "count", "value": {"$expr": {
                "op": "add", "left": {"$bind": "state.count"}, "right": {"literal": 1}}}}},
            {"command": {"name": "count.save", "payload": {"by": 1}, "statusPath": "saving"}}
        ]}}
    ]}
}"#)?;

// The host answers commands, and nothing else.
let mut runtime = Runtime::new(document).with_host(Host::new().with_commands());

// Draw what `render` gives. A click runs the actions of the node's event.
let clicked = runtime.render()?.find("add").and_then(|node| node.event("onClick")).cloned();
let report = runtime.run(&clicked.expect("the button has the event"), None);
assert!(report.is_ok());

// Do what the document asks for, and answer.
for effect in report.effects {
    match effect {
        Effect::Request(pending) => {
            let answer = match pending.request() {
                Request::Command(command) => json!({"done": command.name}),
                _ => unreachable!("the host turned on commands only"),
            };
            runtime.settle(pending, Ok(answer));
        }
        Effect::Navigate(route) => println!("go to {route}"),
        Effect::Snackbar { message, .. } => println!("{message}"),
        _ => {}
    }
}

let screen = runtime.render()?;
assert_eq!(screen.find("total").unwrap().prop("value"), Some(&json!(1)));
assert_eq!(runtime.state().get("saving"), Some(&json!("success")));
# Ok::<(), uidl_runtime::Error>(())
```

A request may take as long as it needs. Keep the `Pending`, send the request with the async runtime
you use, and call `settle` when the answer is there. The document shows its loading state meanwhile.

### Data sources

A document names the rows it needs with `$query`. Call `load_sources` when the document starts and
after each change of the state. It returns a request for each source whose query changed, and none
otherwise. Answer with `{"rows": [...], "total": 12}`. When answers arrive in another order than they
were asked for, only the latest one counts.

### Components

An instance of a definition gives its `args`, and the nodes of the definition read them as
`param.<name>`. The rendered tree has the values, the variants and the actions of each instance in
place. `RenderedNode::event` gives the actions to run. A document whose actions grow too large, by
giving them on twice from component to component, is refused with `ErrorCode::Render`.

### What is left to you

- **Drawing.** A node keeps token references in its `style`, such as `{semantic.color.surface}`.
  `Theme::resolve_token` gives their value and `token_ref_to_css_var` their CSS variable.
  `breakpoints` names the screen sizes a node is shown on.
- **Sending.** For `Request::Api` the crate checks the host name against `Host::with_api_hosts`. Do
  not follow a redirect to another host, and bound the time and the size of the answer. For
  `Request::Download` you decide which addresses to accept.
- **Checking a document before it is published.** `validate_document` and `validate_action` check the
  shape. The semantic rules, such as unknown widget types and wrong props, are checked by
  `npx uidl-validate` of the npm package.

## Speed

Middle times of `cargo run --release --example scale` on an Apple M3, for a page of cards with a
condition, a binding and an expression in each:

| Nodes | JSON | Parse and check | Render |
|---|---|---|---|
| 100 | 12 KiB | 0.10 ms | 0.05 ms |
| 1,000 | 122 KiB | 1.0 ms | 0.5 ms |
| 10,000 | 1.2 MiB | 12 ms | 5 ms |
| 100,000 | 12 MiB | 123 ms | 58 ms |

One pass renders at most 100,000 nodes unless you set another limit with `Runtime::with_max_nodes`.

## Develop

```bash
cargo test
cargo clippy --all-targets -- -D warnings
cargo fmt --check
cargo run --example render -- ../runtime-flutter/example/dashboard.json
```

The tests read `../conformance`, so run them in a checkout of the whole repository.
