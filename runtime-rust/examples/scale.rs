//! How the time of each step grows with the size of a document:
//!
//! ```text
//! cargo run --release --example scale
//! ```

use std::error::Error;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use uidl_runtime::{Document, Runtime};

/// A page of cards with bindings, a condition and an expression in each, of about `nodes` nodes.
fn page(nodes: usize) -> Value {
    let card = |index: usize| {
        json!({
            "id": format!("card-{index}"), "type": "Panel", "style": {"padding": "{spacing.md}"},
            "visibility": {"condition": {"op": "gt", "left": {"$bind": "state.count"},
                                         "right": {"literal": -1}}},
            "children": [
                {"id": format!("title-{index}"), "type": "Text",
                 "props": {"value": {"$bind": "state.user.name"}}},
                {"id": format!("sum-{index}"), "type": "Badge",
                 "props": {"label": {"$expr": {"op": "add", "left": {"$bind": "state.count"},
                                               "right": {"literal": index}}}}},
                {"id": format!("go-{index}"), "type": "Button", "props": {"label": "Open"},
                 "events": {"onClick": [{"setState": {"path": "open", "value": index}}]}},
            ],
        })
    };
    let cards: Vec<_> = (0..nodes / 4).map(card).collect();
    json!({
        "version": "1.0", "id": "page", "name": "Page",
        "state": {"count": 1, "user": {"name": "Ada"}},
        "root": {"id": "root", "type": "Column", "children": cards},
    })
}

/// The middle time of a number of runs that together take about a second.
fn time<T>(mut step: impl FnMut() -> T) -> Duration {
    let start = Instant::now();
    let mut times = Vec::new();
    while times.len() < 5 || (start.elapsed() < Duration::from_secs(1) && times.len() < 1000) {
        let start = Instant::now();
        let result = step();
        times.push(start.elapsed());
        drop(result);
    }
    times.sort_unstable();
    times[times.len() / 2]
}

fn main() -> Result<(), Box<dyn Error>> {
    println!("   nodes      size     parse and check    render    action and render");
    for nodes in [100, 1_000, 10_000, 100_000] {
        let text = page(nodes).to_string();
        let parse = time(|| Document::parse(&text));
        let mut runtime = Runtime::new(Document::parse(&text)?).with_max_nodes(usize::MAX);
        runtime.render()?;
        let render = time(|| drop(runtime.render()));
        let action = json!({"setState": {"path": "count", "value": {"$bind": "event"}}});
        let mut count = 0;
        let change = time(|| {
            count += 1;
            assert!(runtime.run(&action, Some(&json!(count))).is_ok());
            drop(runtime.render());
        });
        let size = text.len() / 1024;
        println!("{nodes:>8} {size:>6} KiB {parse:>16.2?} {render:>12.2?} {change:>16.2?}");
    }
    Ok(())
}
