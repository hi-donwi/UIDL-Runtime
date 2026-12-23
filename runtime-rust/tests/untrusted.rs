//! Documents, state and answers that are wrong on purpose. Nothing here may panic, and nothing
//! may take long.

use serde_json::{json, Value};
use uidl_runtime::{validate_action, Document, Effect, Host, Runtime};

/// Values no field of a document expects, in the place of every field in turn.
fn odd_values() -> [Value; 9] {
    [
        Value::Null,
        json!(true),
        json!(-1.5),
        json!(""),
        json!("__proto__"),
        json!([]),
        json!([null, 1, {}]),
        json!({}),
        json!({"$bind": 5, "$expr": [], "op": {}}),
    ]
}

/// The JSON pointer of everything inside `value`.
fn places(value: &Value, at: &str, found: &mut Vec<String>) {
    let mut inside = |key: &str, value: &Value| {
        let at = format!("{at}/{}", key.replace('~', "~0").replace('/', "~1"));
        found.push(at.clone());
        places(value, &at, found);
    };
    match value {
        Value::Object(fields) => fields.iter().for_each(|(key, value)| inside(key, value)),
        Value::Array(items) => {
            let items = items.iter().enumerate();
            items.for_each(|(index, value)| inside(&index.to_string(), value));
        }
        _ => {}
    }
}

fn document() -> Value {
    json!({
        "version": "1.0", "id": "d", "name": "d", "theme": "t",
        "state": {"n": 1, "rows": [{"v": 1}], "$data": {"q": {"rows": [1]}}},
        "dataSources": {"q": {"$query": {"page": {"$bind": "state.n"}}}, "fixed": [{"v": 2}]},
        "definitions": {"card": {"id": "c", "type": "Panel", "slots": {"end": []},
                                 "children": [{"id": "t", "type": "Text"}]}},
        "root": {"id": "root", "type": "Column", "themeRef": "x", "children": [
            {"id": "a", "type": "Text", "componentId": "card", "responsive": {"gap": {"md": 1}},
             "props": {"value": {"$bind": "state.n"},
                       "sum": {"$expr": {"op": "sum", "source": {"$bind": "data.fixed"},
                                         "field": "v"}}},
             "visibility": {"condition": {"op": "gt", "left": {"$bind": "state.n"},
                                          "right": {"literal": 0}}, "breakpoints": ["wide"]}},
            {"id": "b", "type": "Row", "repeat": {"dataSource": "fixed", "itemName": "it"}},
        ]},
    })
}

fn actions() -> Value {
    json!([
        {"setState": {"path": "a.b", "value": {"$expr": {"op": "add", "left": {"$bind": "state.n"},
                                                         "right": {"literal": 1}}}}},
        {"if": {"condition": {"$bind": "state.n"}, "then": {"navigate": {"route": "/"}}}},
        {"mutate": {"operation": "update", "collection": "c", "id": 1, "payload": {"a": [1]},
                    "statusPath": "s", "resultPath": "r",
                    "onSuccess": {"setState": {"path": "z", "value": null}}}},
        {"query": {"target": "q", "onError": {"showSnackbar": {"message": "m"}}}},
        {"api": {"url": "https://a.example/", "method": "GET", "dataSource": "x"}},
        {"command": {"name": "n"}}, {"download": {"url": "u"}}, {"validate": {"fields": ["a"]}},
        {"showDialog": {"title": "t", "content": "c"}},
    ])
}

/// Everything a host does with a document, with answers of every kind.
fn use_all_of(document: Document, action: &Value) {
    let host = Host::new()
        .with_mutations()
        .with_commands()
        .with_downloads()
        .with_queries()
        .with_api_hosts(["*.example", ""]);
    let mut runtime = Runtime::new(document).with_host(host);
    let answers = odd_values();
    let mut effects = runtime.load_sources();
    effects.extend(runtime.run(action, Some(&json!({"v": 1}))).effects);
    for (index, effect) in effects.into_iter().enumerate() {
        if let Effect::Request(pending) = effect {
            runtime.settle(pending, Ok(answers[index % answers.len()].clone()));
        }
    }
    if let Ok(rendered) = runtime.render() {
        rendered.nodes.iter().for_each(|node| drop(node.to_value()));
    }
}

#[test]
fn survives_an_odd_value_in_any_place() {
    let whole = json!({"document": document(), "actions": actions()});
    let mut pointers = Vec::new();
    places(&whole, "", &mut pointers);
    assert!(pointers.len() > 100, "{}", pointers.len());

    let (mut used, mut refused) = (0, 0);
    for pointer in &pointers {
        for odd in odd_values() {
            let mut changed = whole.clone();
            *changed.pointer_mut(pointer).expect("the place is there") = odd;
            let _ = validate_action(&changed["actions"][0]);
            match Document::from_value(changed["document"].clone()) {
                Ok(document) => {
                    use_all_of(document, &changed["actions"]);
                    used += 1;
                }
                Err(_) => refused += 1,
            }
        }
    }
    assert!(
        used > 500 && refused > 200,
        "{used} used and {refused} refused"
    );
}

#[test]
fn refuses_text_that_is_no_document() {
    for text in ["", "{", "null", "[]", "5", "{\"version\":\"1.0\"}"] {
        assert!(Document::parse(text).is_err(), "{text}");
    }
    let deep = "[".repeat(100_000);
    assert!(Document::parse(&deep).is_err());
}

#[test]
fn a_name_the_language_of_another_runtime_reserves_is_only_a_name() {
    let mut document = document();
    document["dataSources"]["constructor"] = json!([1]);
    document["root"]["children"][1]["repeat"] = json!({"dataSource": "constructor"});
    let runtime = Runtime::new(Document::from_value(document).expect("the shape is right"));
    // It is no data source, so the node is shown once and not for each row.
    let rendered = runtime.render().expect("it renders");
    assert!(rendered.find("b").is_some() && rendered.find("b-repeat-0").is_none());
}
