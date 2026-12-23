//! Prints what a document shows as JSON, for a look at a document without a user interface:
//!
//! ```text
//! cargo run --example render -- ../runtime-flutter/example/dashboard.json
//! ```

use std::error::Error;

use uidl_runtime::{Document, Runtime};

fn main() -> Result<(), Box<dyn Error>> {
    let path = std::env::args()
        .nth(1)
        .ok_or("give the path of a document")?;
    let runtime = Runtime::new(Document::parse(&std::fs::read_to_string(path)?)?);
    let rendered = runtime.render()?;
    for node in &rendered.nodes {
        println!("{}", serde_json::to_string_pretty(&node.to_value())?);
    }
    for failure in &rendered.failures {
        eprintln!("{} {}: {}", failure.code, failure.node_id, failure.message);
    }
    Ok(())
}
