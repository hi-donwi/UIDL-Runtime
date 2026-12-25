//! Every active case of `conformance/cases/`, the same files the other runtimes run.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use uidl_runtime::{
    evaluate, is_met, token_ref_to_css_var, validate_action, Document, ErrorCode, RenderedNode,
    Runtime, Scope, Theme,
};

/// How many active cases each class has. A case that is added or lost without a change here
/// fails, so no case is passed over in silence.
const CASES: [(&str, usize); 10] = [
    ("action", 11),
    ("action-exec", 9),
    ("binding", 11),
    ("condition", 10),
    ("data", 2),
    ("error", 6),
    ("event", 4),
    ("expression", 58),
    ("render", 20),
    ("theme", 8),
];

fn conformance() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../conformance")
}

fn read(path: &Path) -> Value {
    let text = fs::read_to_string(path).unwrap_or_else(|error| panic!("{path:?}: {error}"));
    serde_json::from_str(&text).unwrap_or_else(|error| panic!("{path:?}: {error}"))
}

fn active_cases() -> Vec<Value> {
    let mut cases = Vec::new();
    for class in fs::read_dir(conformance().join("cases")).expect("the cases are there") {
        for file in fs::read_dir(class.expect("a class").path()).expect("a folder") {
            cases.push(read(&file.expect("a case").path()));
        }
    }
    cases.retain(|case| case["status"] == "active");
    cases
}

/// The nodes as a case writes them, with the props that `expected` names.
fn shown(nodes: &[RenderedNode], expected: &[Value]) -> Value {
    let node = |(index, node): (usize, &RenderedNode)| {
        let expected = expected.get(index).unwrap_or(&Value::Null);
        let mut shown_node = json!({"id": node.id, "type": node.kind});
        if let Some(props) = expected["props"].as_object() {
            let value = |name: &String| node.prop(name).cloned().unwrap_or_default();
            shown_node["props"] = props
                .keys()
                .map(|name| (name.clone(), value(name)))
                .collect();
        }
        let in_slots = node.slots.iter().flat_map(|(_, nodes)| nodes);
        let inside: Vec<_> = node.children.iter().chain(in_slots).cloned().collect();
        if !inside.is_empty() {
            let expected = expected["children"].as_array();
            shown_node["children"] = shown(&inside, expected.map_or(&[], Vec::as_slice));
        }
        shown_node
    };
    nodes.iter().enumerate().map(node).collect()
}

/// JSON has one kind of number, so 12 and 12.0 are the same value.
fn same(left: &Value, right: &Value) -> bool {
    match (left, right) {
        (Value::Number(left), Value::Number(right)) => left.as_f64() == right.as_f64(),
        (Value::Array(left), Value::Array(right)) => {
            left.len() == right.len() && left.iter().zip(right).all(|(a, b)| same(a, b))
        }
        (Value::Object(left), Value::Object(right)) => {
            let is_in_right =
                |(key, a): (&String, &Value)| right.get(key).is_some_and(|b| same(a, b));
            left.len() == right.len() && left.iter().all(is_in_right)
        }
        (left, right) => left == right,
    }
}

fn runtime(document: Value) -> Runtime {
    Runtime::new(Document::from_value(document).expect("the document is valid"))
}

fn document_with(state: &Value) -> Value {
    json!({"version": "1.0", "id": "case", "name": "case", "state": state,
           "root": {"id": "root", "type": "Container"}})
}

/// What this runtime gives for the case, where a missing value is `null` as in the files.
fn outcome(case: &Value) -> Value {
    let input = &case["input"];
    match case["class"].as_str().expect("a class") {
        "expression" => {
            let scope = Scope::from_value(&case["context"]);
            evaluate(input, &scope).map_or(Value::Null, |value| value.into_owned())
        }
        "condition" => is_met(input, &Scope::from_value(&case["context"])).into(),
        "binding" => {
            let path = input["$bind"].as_str().expect("a path");
            let scope = Scope::from_value(&case["context"]);
            scope
                .resolve(path)
                .map_or(Value::Null, |value| value.into_owned())
        }
        "action" => validate_action(input).is_empty().into(),
        "action-exec" => {
            let mut runtime = runtime(document_with(&case["context"]["state"]));
            let error = runtime.run(input, None).error;
            let state = runtime.state().value();
            match error {
                None => json!({"ok": true, "state": state}),
                Some(error) => json!({"ok": false, "code": error.code.as_str(), "state": state}),
            }
        }
        "theme" => {
            let name = input["theme"].as_str().expect("a theme");
            let theme = Theme::new(read(&conformance().join(format!("themes/{name}.json"))));
            let reference = input["ref"].as_str().expect("a reference");
            if reference.starts_with('{') {
                token_ref_to_css_var(reference).into()
            } else {
                theme.resolve_token(reference).cloned().unwrap_or_default()
            }
        }
        "render" => {
            let runtime = runtime(input.clone());
            let rendered = runtime.render().expect("the document renders");
            assert_eq!(rendered.failures, [], "{}", case["id"]);
            match case["expected"].as_array() {
                Some(expected) => shown(&rendered.nodes, expected),
                None => (rendered.nodes.len() == 1).into(),
            }
        }
        "event" => {
            let mut runtime = runtime(input.clone());
            for fired in case["context"]["fire"].as_array().expect("events") {
                let id = fired["node"].as_str().expect("the id of a node");
                let event = fired["event"].as_str().expect("the name of an event");
                let rendered = runtime.render().expect("the document renders");
                let node = rendered.find(id).unwrap_or_else(|| panic!("{id} is shown"));
                if let Some(actions) = node.event(event).cloned() {
                    // An action that is refused stops there, and the case compares the state.
                    let _ = runtime.run(&actions, None);
                }
            }
            json!({"state": runtime.state().value()})
        }
        "data" => {
            let mut document = document_with(&json!({}));
            let name = input["key"].as_str().expect("a name");
            document["dataSources"] = json!({ name: input["config"] });
            let runtime = runtime(document);
            let rows = runtime.scope().resolve(&format!("data.{name}"));
            rows.map_or(Value::Null, |rows| rows.into_owned())
        }
        "error" if case["expected"] == ErrorCode::UnknownAction.as_str() => {
            let report = runtime(document_with(&json!({}))).run(input, None);
            report.error.map(|error| error.code.as_str()).into()
        }
        "error" => {
            let error = Document::from_value(input.clone()).err();
            error.map(|error| error.code.as_str()).into()
        }
        class => panic!("no test for the class {class}"),
    }
}

#[test]
fn passes_every_shared_case() {
    let mut counts = BTreeMap::new();
    let mut failures = Vec::new();
    for case in active_cases() {
        *counts
            .entry(case["class"].as_str().expect("a class").to_owned())
            .or_insert(0) += 1;
        let given = outcome(&case);
        if !same(&given, &case["expected"]) {
            failures.push(format!(
                "{}: {given} instead of {}",
                case["id"], case["expected"]
            ));
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
    let expected = CASES.map(|(class, count)| (class.to_owned(), count));
    assert_eq!(counts, BTreeMap::from(expected));
}
