//! The parameters and the variants of a component, beside what `conformance/cases` asks for.

use serde_json::{json, Map, Value};
use uidl_runtime::{Document, ErrorCode, Runtime};

fn document(definitions: Value, root: Value, state: Value) -> Value {
    json!({
        "version": "1.0", "id": "d", "name": "d",
        "state": state, "definitions": definitions, "root": root,
    })
}

fn runtime(definitions: Value, root: Value, state: Value) -> Runtime {
    let document = document(definitions, root, state);
    Runtime::new(Document::from_value(document).expect("the document is valid"))
}

/// Definitions that each give the action they were given to the next one, `written` twice.
fn doubling(levels: usize, written: &Value) -> Value {
    let params = json!({"x": {"type": "action"}});
    let mut definitions = Map::new();
    for level in 0..levels {
        let next = json!({"id": "n", "type": "Column", "componentId": format!("d{}", level + 1),
                          "args": {"x": written}});
        definitions.insert(
            format!("d{level}"),
            json!({"id": "d", "type": "Column", "params": params, "children": [next]}),
        );
    }
    definitions.insert(
        format!("d{levels}"),
        json!({"id": "d", "type": "Button", "params": params,
               "events": {"onClick": {"$bind": "param.x"}}}),
    );
    Value::Object(definitions)
}

#[test]
fn refuses_actions_that_grow_with_every_component() {
    let root = json!({"id": "r", "type": "Column", "componentId": "d0",
                      "args": {"x": {"setState": {"path": "n", "value": 1}}}});
    let reference = json!({"$bind": "param.x"});
    for twice in [
        json!([reference, reference]),
        json!({"if": {"condition": {"literal": true}, "then": reference, "else": reference}}),
    ] {
        let few = runtime(doubling(4, &twice), root.clone(), json!({}));
        few.render().expect("sixteen actions are few");

        let many = runtime(doubling(60, &twice), root.clone(), json!({}));
        let error = many.render().expect_err("there are too many actions");
        assert_eq!(error.code, ErrorCode::Render);
    }
}

#[test]
fn gives_each_row_its_own_arguments_and_variant() {
    let definitions = json!({"badge": {
        "id": "badge", "type": "Text",
        "params": {"tone": {"type": "string", "enum": ["good", "bad"], "default": "good"}},
        "variants": {"tone": {"bad": {"badge": {"props": {"value": "bad"}, "themeRef": "danger"}}}},
        "props": {"value": "good"},
    }});
    let root = json!({"id": "b", "type": "Text", "componentId": "badge",
                      "args": {"tone": {"$bind": "local.item"}},
                      "repeat": {"dataSource": ["bad", "good", "unknown", null]}});
    let runtime = runtime(definitions, root, json!({}));
    let shown = runtime.render().unwrap();
    let values: Vec<_> = shown.nodes.iter().map(|node| node.prop("value")).collect();
    let [good, bad] = [json!("good"), json!("bad")];
    assert_eq!(values, [Some(&bad), Some(&good), Some(&good), Some(&good)]);
}

#[test]
fn shows_the_layer_below_a_prop_whose_parameter_holds_nothing() {
    let definitions = json!({"card": {
        "id": "card", "type": "Panel",
        "params": {"big": {"type": "boolean"}, "title": {"type": "string"}},
        "props": {"title": "Untitled", "note": {"$bind": "param.title"}},
        "variants": {"big": {"true": {"card": {"props": {"title": {"$bind": "param.title"}}}}}},
    }});
    let instance = |args: Value| {
        json!({"id": "c", "type": "Panel", "componentId": "card",
                                       "args": args})
    };
    let title = |args: Value| {
        let runtime = runtime(definitions.clone(), instance(args), json!({}));
        let shown = runtime.render().unwrap();
        shown.find("c").unwrap().prop("title").cloned()
    };
    assert_eq!(
        title(json!({"big": true, "title": "Tea"})),
        Some(json!("Tea"))
    );
    assert_eq!(title(json!({"title": "Tea"})), Some(json!("Untitled")));
}

#[test]
fn never_runs_an_action_that_comes_from_the_state() {
    let definitions = json!({"button": {
        "id": "b", "type": "Button", "params": {"press": {"type": "action"}},
        "events": {"onClick": {"$bind": "param.press"}},
    }});
    let root = json!({"id": "b", "type": "Button", "componentId": "button",
                      "args": {"press": {"$bind": "state.action"}}});
    let state = json!({"action": {"setState": {"path": "n", "value": 1}}});
    let runtime = runtime(definitions, root, state);
    let shown = runtime.render().unwrap();
    assert_eq!(shown.find("b").unwrap().event("onClick"), None);
}

#[test]
fn checks_what_a_definition_declares() {
    let check = |params: Value, variants: Value| {
        let definitions = json!({"c": {"id": "c", "type": "Text", "params": params,
                                       "variants": variants}});
        let root = json!({"id": "r", "type": "Column"});
        Document::from_value(document(definitions, root, json!({})))
    };
    check(
        json!({"a": {"type": "string", "enum": ["x"], "default": "x", "required": true,
                     "description": "d"}}),
        json!({"a": {"x": {"c": {"style": {"gap": 1}, "visibility": {"breakpoints": ["wide"]}}}}}),
    )
    .expect("every field is known");

    for (params, variants) in [
        (json!([]), json!({})),
        (json!({"a": {}}), json!({})),
        (json!({"a": {"type": "text"}}), json!({})),
        (json!({"a": {"type": "string", "enum": []}}), json!({})),
        (json!({"a": {"type": "string", "other": 1}}), json!({})),
        (
            json!({"a": {"type": "string"}}),
            json!({"a": {"x": {"c": {"type": "Row"}}}}),
        ),
    ] {
        let error = check(params.clone(), variants).expect_err("it is no parameter");
        assert_eq!(error.code, ErrorCode::DocumentValidation, "{params}");
    }
}
