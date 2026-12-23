//! What a document shows.

use serde_json::{json, Value};
use uidl_runtime::{Document, ErrorCode, Rendered, Runtime, Theme, MAX_NODE_DEPTH, WIDGET_TYPES};

fn document(root: Value, more: Value) -> Document {
    let mut document = json!({"version": "1.0", "id": "d", "name": "d", "root": root});
    for (key, value) in more.as_object().expect("the other fields") {
        document[key] = value.clone();
    }
    Document::from_value(document).expect("the document is valid")
}

fn runtime(root: Value, more: Value) -> Runtime {
    Runtime::new(document(root, more))
}

fn ids(rendered: &Rendered<'_>) -> Vec<String> {
    fn collect(node: &Value, ids: &mut Vec<String>) {
        ids.push(node["id"].as_str().expect("an id").to_owned());
        let slots = node["slots"]
            .as_object()
            .into_iter()
            .flat_map(|slots| slots.values());
        for nodes in node.get("children").into_iter().chain(slots) {
            for node in nodes.as_array().expect("nodes") {
                collect(node, ids);
            }
        }
    }
    let mut ids = Vec::new();
    for node in &rendered.nodes {
        collect(&node.to_value(), &mut ids);
    }
    ids
}

#[test]
fn resolves_props_and_leaves_out_what_has_no_value() {
    let runtime = runtime(
        json!({"id": "t", "type": "Text", "testId": "greeting",
            "props": {
                "value": {"$bind": "state.name"},
                "missing": {"$bind": "state.nobody"},
                "count": {"$expr": {"op": "add", "left": {"$bind": "state.n"}, "right": {"literal": 1}}},
                "user": {"$bind": "session.user"},
                "nested": {"inner": {"$bind": "state.name"}},
                "dangerouslySetInnerHTML": {"__html": "<b>"}, "key": 1, "ref": 2,
            },
            "style": {"color": "{semantic.color.text}"},
            "events": {"onClick": [{"validate": {"fields": []}}]},
            "visibility": {"breakpoints": ["desktop"]}}),
        json!({"state": {"name": "Ada", "n": 41}}),
    )
    .with_session(json!({"user": "u1"}));
    let rendered = runtime.render().expect("it renders");
    assert_eq!(rendered.failures, []);
    assert_eq!(
        rendered.nodes[0].to_value(),
        json!({
            "id": "t", "type": "Text",
            "props": {"value": "Ada", "count": 42, "user": "u1",
                      "nested": {"inner": {"$bind": "state.name"}}},
            "style": {"color": "{semantic.color.text}"},
            "events": {"onClick": [{"validate": {"fields": []}}]},
            "breakpoints": ["desktop"], "testId": "greeting",
        })
    );
    let node = rendered.find("t").expect("the node");
    assert_eq!(node.prop("value"), Some(&json!("Ada")));
    assert_eq!(node.prop("missing"), None);
    assert_eq!(node.style("color"), Some(&json!("{semantic.color.text}")));
    assert!(node.event("onClick").is_some() && node.event("onChange").is_none());
}

#[test]
fn hides_a_node_whose_condition_is_not_met() {
    let text =
        |id: &str, visibility: Value| json!({"id": id, "type": "Text", "visibility": visibility});
    let mut runtime = runtime(
        json!({"id": "root", "type": "Column", "children": [
            text("bound", json!({"condition": {"$bind": "state.open"}})),
            text("compared", json!({"condition": {"op": "gt", "left": {"$bind": "state.n"},
                                                  "right": {"literal": 2}}})),
            text("null", json!({"condition": null})),
            text("none", json!({})),
        ]}),
        json!({"state": {"open": false, "n": 1}}),
    );
    assert_eq!(ids(&runtime.render().unwrap()), ["root", "null", "none"]);
    runtime.state_mut().set("open", json!(true)).unwrap();
    runtime.state_mut().set("n", json!(3)).unwrap();
    let shown = ["root", "bound", "compared", "null", "none"];
    assert_eq!(ids(&runtime.render().unwrap()), shown);
}

#[test]
fn repeats_a_node_for_each_row() {
    let runtime = runtime(
        json!({"id": "root", "type": "Column", "children": [
            {"id": "row", "type": "Row",
             "repeat": {"dataSource": "orders", "itemName": "order"},
             "visibility": {"condition": {"op": "neq", "left": {"$bind": "local.order.name"},
                                          "right": {"literal": "hidden"}}},
             "children": [{"id": "name", "type": "Text", "props": {
                 "value": {"$bind": "local.order.name"}, "at": {"$bind": "local.index"}}}]},
            {"id": "unknown", "type": "Text", "repeat": {"dataSource": "nothing"}},
        ]}),
        json!({"dataSources": {"orders": [
            {"name": "first"}, {"name": "hidden"}, {"name": "last", "x": {"$bind": "state.secret"}},
        ]}, "state": {"secret": "s"}}),
    );
    let rendered = runtime.render().expect("it renders");
    let rows = &rendered.nodes[0].children;
    let shown: Vec<_> = rows.iter().map(|row| row.id.as_ref()).collect();
    assert_eq!(shown, ["row-repeat-0", "row-repeat-2", "unknown"]);
    let last = &rows[1];
    // The row is data: what looks like a binding in it stays as it is.
    let order = json!({"name": "last", "x": {"$bind": "state.secret"}});
    assert_eq!(last.prop("order"), Some(&order));
    assert_eq!(last.children[0].prop("value"), Some(&json!("last")));
    assert_eq!(last.children[0].prop("at"), Some(&json!(2)));
}

#[test]
fn gives_a_widget_the_rows_of_its_data_source() {
    let table = |id: &str, props: Value| json!({"id": id, "type": "DataTable", "props": props});
    let runtime = runtime(
        json!({"id": "root", "type": "Column", "children": [
            table("inline", json!({"dataSource": "orders"})),
            table("own", json!({"dataSource": "orders", "rows": []})),
            table("query", json!({"dataSource": "remote"})),
            table("nobody", json!({"dataSource": "nothing"})),
        ]}),
        json!({"dataSources": {"orders": [1, 2], "remote": {"$query": {"collection": "o"}}}}),
    );
    let rendered = runtime.render().unwrap();
    let rows = |index: usize| rendered.nodes[0].children[index].prop("rows").cloned();
    assert_eq!(rows(0), Some(json!([1, 2])));
    assert_eq!(rows(1), Some(json!([])));
    assert_eq!(rows(2), Some(json!([])));
    assert_eq!(rows(3), None);
}

fn cards() -> Value {
    json!({"definitions": {"card": {
        "id": "box", "type": "Panel",
        "props": {"title": "Card", "tone": "plain"}, "style": {"gap": 1, "color": "red"},
        "events": {"onOpen": []},
        "children": [{"id": "body", "type": "Text", "props": {"value": "default"}}],
        "slots": {"header": [{"id": "h", "type": "Text"}], "footer": [{"id": "f", "type": "Text"}]},
    }}})
}

#[test]
fn expands_a_definition_with_what_the_instance_sets_on_top() {
    let runtime = runtime(
        json!({"id": "root", "type": "Row", "children": [
            {"id": "a", "type": "Container", "componentId": "card"},
            {"id": "b", "type": "Container", "componentId": "card",
             "props": {"title": "Mine"}, "style": {"color": "blue"}, "events": {"onClose": []},
             "children": [{"id": "own", "type": "Text"}],
             "slots": {"footer": [{"id": "g", "type": "Text"}], "side": []}},
        ]}),
        cards(),
    );
    let rendered = runtime.render().unwrap();
    assert_eq!(
        rendered.nodes[0].children[0].to_value(),
        json!({
            "id": "a", "type": "Panel",
            "props": {"title": "Card", "tone": "plain"}, "style": {"gap": 1, "color": "red"},
            "events": {"onOpen": []},
            "children": [{"id": "a__body", "type": "Text", "props": {"value": "default"}}],
            "slots": {"header": [{"id": "a__h", "type": "Text"}],
                      "footer": [{"id": "a__f", "type": "Text"}]},
        })
    );
    assert_eq!(
        rendered.nodes[0].children[1].to_value(),
        json!({
            "id": "b", "type": "Panel",
            "props": {"tone": "plain", "title": "Mine"}, "style": {"gap": 1, "color": "blue"},
            "events": {"onOpen": [], "onClose": []},
            "children": [{"id": "own", "type": "Text"}],
            "slots": {"header": [{"id": "b__h", "type": "Text"}],
                      "footer": [{"id": "g", "type": "Text"}], "side": []},
        })
    );
}

#[test]
fn puts_a_card_inside_a_card_and_stops_a_definition_that_contains_itself() {
    let nested = json!({"id": "outer", "type": "Panel", "componentId": "card", "children": [
        {"id": "inner", "type": "Panel", "componentId": "card"}]});
    let runtime_of_cards = runtime(nested, cards());
    let rendered = runtime_of_cards.render().unwrap();
    assert_eq!(rendered.failures, []);
    assert!(rendered.find("inner__body").is_some());

    let circle = runtime(
        json!({"id": "root", "type": "Column", "componentId": "a"}),
        json!({"definitions": {
            "a": {"id": "x", "type": "Column", "children": [
                {"id": "b", "type": "Column", "componentId": "b"}, {"id": "t", "type": "Text"}]},
            "b": {"id": "y", "type": "Column", "children": [
                {"id": "a", "type": "Column", "componentId": "a"}]},
        }}),
    );
    let rendered = circle.render().unwrap();
    assert_eq!(ids(&rendered), ["root", "root__b", "root__t"]);
    assert_eq!(rendered.failures.len(), 1);
    assert_eq!(rendered.failures[0].node_id, "root__b__a");
    assert_eq!(rendered.failures[0].code, ErrorCode::DocumentValidation);
}

#[test]
fn leaves_out_a_node_nobody_can_show_and_shows_the_rest() {
    let root = json!({"id": "root", "type": "Column", "children": [
        {"id": "map", "type": "Map"},
        {"id": "gone", "type": "Text", "componentId": "nobody"},
        {"id": "own", "type": "custom", "ref": "Signature", "repeat": {"dataSource": [1, 2]}},
        {"id": "text", "type": "Text"},
    ]});
    let runtime = runtime(root, json!({}));
    let rendered = runtime.render().unwrap();
    assert_eq!(ids(&rendered), ["root", "own", "text"]);
    let failures = rendered.failures.iter();
    let failures: Vec<_> = failures
        .map(|failure| (&*failure.node_id, failure.code))
        .collect();
    let unsupported = ErrorCode::UnsupportedComponent;
    assert_eq!(failures, [("map", unsupported), ("gone", unsupported)]);

    let runtime = runtime.with_widgets(["Map"]);
    assert_eq!(
        ids(&runtime.render().unwrap()),
        ["root", "map", "own", "text"]
    );
}

#[test]
fn puts_a_theme_variant_and_screen_sizes_into_the_style() {
    let theme = json!({"variants": {"button": [{"name": "primary",
        "props": {"tone": "strong", "label": "Go"}, "style": {"color": "white", "padding": 4}}]}});
    let runtime = runtime(
        json!({"id": "b", "type": "Button", "themeRef": "primary",
               "props": {"label": "Send"}, "style": {"padding": 8, "gap": {"base": 1, "lg": 3}},
               "responsive": {"padding": {"md": 12}, "gap": {"md": 2}, "margin": {"md": 1}}}),
        json!({}),
    )
    .with_theme(Theme::new(theme));
    let rendered = runtime.render().unwrap();
    assert_eq!(
        rendered.nodes[0].to_value(),
        json!({"id": "b", "type": "Button",
            "props": {"tone": "strong", "label": "Send"},
            "style": {"color": "white", "padding": {"base": 8, "md": 12},
                      "gap": {"base": 1, "lg": 3, "md": 2}, "margin": {"md": 1}}})
    );
}

/// Each definition holds ten instances of the next, so the document doubles in length and
/// grows ten times in nodes with each one.
fn definitions_that_grow(levels: usize) -> (Value, Value) {
    let instances = |of: usize| -> Vec<Value> {
        let instance = |index| json!({"id": format!("n{index}"), "type": "Column", "componentId": format!("d{of}")});
        (0..10).map(instance).collect()
    };
    let mut definitions = json!({ format!("d{levels}"): {"id": "leaf", "type": "Text"} });
    for level in 0..levels {
        definitions[format!("d{level}")] =
            json!({"id": "c", "type": "Column", "children": instances(level + 1)});
    }
    let root = json!({"id": "root", "type": "Column", "componentId": "d0"});
    (root, json!({ "definitions": definitions }))
}

#[test]
fn stops_at_the_limit_of_nodes() {
    let (root, definitions) = definitions_that_grow(2);
    let small = runtime(root, definitions);
    assert_eq!(ids(&small.render().unwrap()).len(), 111);
    assert!(small.with_max_nodes(110).render().is_err());

    let (root, definitions) = definitions_that_grow(12);
    let error = runtime(root, definitions)
        .render()
        .expect_err("a trillion nodes");
    assert_eq!(error.code, ErrorCode::Render);

    let many = json!({"id": "root", "type": "Text", "repeat": {"dataSource": vec![1; 200]}});
    assert_eq!(
        runtime(many.clone(), json!({}))
            .render()
            .unwrap()
            .nodes
            .len(),
        200
    );
    assert!(runtime(many, json!({}))
        .with_max_nodes(199)
        .render()
        .is_err());
}

#[test]
fn stops_at_the_limit_of_depth() {
    let deep = |levels: usize, inside: Value| {
        (1..levels).fold(
            inside,
            |inside, _| json!({"id": "n", "type": "Column", "children": [inside]}),
        )
    };
    let leaf = json!({"id": "n", "type": "Text"});
    let whole = runtime(deep(MAX_NODE_DEPTH, leaf.clone()), json!({}));
    assert_eq!(ids(&whole.render().unwrap()).len(), MAX_NODE_DEPTH);

    // Both halves are within the limit, and together they are not.
    let instance = json!({"id": "i", "type": "Column", "componentId": "half"});
    let halves = json!({"definitions": {"half": deep(200, leaf)}});
    let error = runtime(deep(200, instance), halves)
        .render()
        .expect_err("it is too deep");
    assert_eq!(error.code, ErrorCode::Render);
}

#[test]
fn knows_the_widgets_of_the_conformance_matrix() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../docs/conformance-matrix.md");
    let matrix = std::fs::read_to_string(path).expect("the matrix is there");
    let (_, table) = matrix
        .split_once("| Widget |")
        .expect("the table of widgets");
    let rows = table
        .lines()
        .skip(2)
        .take_while(|line| line.starts_with('|'));
    let widgets: Vec<_> = rows
        .map(|row| row.split('|').nth(1).unwrap().trim())
        .collect();
    assert_eq!(widgets, WIDGET_TYPES);
}
