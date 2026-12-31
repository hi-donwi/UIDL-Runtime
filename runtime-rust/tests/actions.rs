//! What an action does, and what it asks of the host.

use serde_json::{json, Value};
use uidl_runtime::{
    Document, Effect, ErrorCode, Host, HostError, Pending, Report, Request, RequestKind, Response,
    Runtime,
};

fn runtime(state: Value, host: Host) -> Runtime {
    let document = json!({
        "version": "1.0", "id": "d", "name": "d", "state": state,
        "root": {"id": "root", "type": "Column"},
        "dataSources": {
            "orders": {"$query": {"collection": "orders", "page": {"$bind": "state.page"},
                                  "owner": {"$bind": "session.user"}, "x": {"$bind": "route.id"}}},
            "fixed": [1],
        },
    });
    let document = Document::from_value(document).expect("the document is valid");
    Runtime::new(document)
        .with_session(json!({"user": "u1"}))
        .with_host(host)
}

fn everything() -> Host {
    Host::new()
        .with_mutations()
        .with_commands()
        .with_downloads()
        .with_queries()
        .with_api_hosts(["api.example.com"])
}

fn only_request(effects: Vec<Effect>) -> Pending {
    let mut effects = effects.into_iter();
    match (effects.next(), effects.next()) {
        (Some(Effect::Request(pending)), None) => pending,
        other => panic!("one request, and not {other:?}"),
    }
}

/// The request of an action that ran to its end.
fn requested(report: Report) -> Pending {
    assert!(report.is_ok(), "{report:?}");
    only_request(report.effects)
}

/// The answer the effects tell of, and the texts of the messages they show.
fn told(effects: &[Effect]) -> (&Response, Vec<&str>) {
    let mut responses = effects.iter().filter_map(|effect| match effect {
        Effect::Responded(response) => Some(response),
        _ => None,
    });
    let messages = effects.iter().filter_map(|effect| match effect {
        Effect::Snackbar { message, .. } => Some(message.as_str()),
        _ => None,
    });
    (responses.next().expect("an answer"), messages.collect())
}

#[test]
fn runs_the_actions_that_need_no_host() {
    let mut runtime = runtime(json!({"open": true, "n": 1}), Host::new());
    let row = json!({"id": 7, "name": "Ada"});
    let report = runtime.run(
        &json!([
            {"setState": {"path": "selected", "value": {"$bind": "event.id"}}},
            {"setState": {"path": "row", "value": null}},
            {"setState": {"path": "n", "value": {"$expr": {"op": "add",
                "left": {"$bind": "state.n"}, "right": {"literal": 1}}}}},
            {"if": {"condition": {"$bind": "state.open"},
                    "then": {"sequence": [{"navigate": {"route": "/orders"}},
                                          {"navigate": {"route": {"$bind": "event.name"}}},
                                          {"navigate": {"route": {"$bind": "event.nothing"}}}]},
                    "else": {"showDialog": {"title": "closed", "content": ""}}}},
            {"showSnackbar": {"message": "saved"}},
            {"showDialog": {"title": "T", "content": "C"}},
            {"validate": {"fields": ["name", "email"]}},
        ]),
        Some(&row),
    );
    assert!(report.is_ok(), "{report:?}");
    let state = json!({"open": true, "n": 2, "selected": 7, "row": row});
    assert_eq!(runtime.state().value(), &state);
    match report.effects.as_slice() {
        [Effect::Navigate(first), Effect::Navigate(second), Effect::Snackbar {
            message,
            duration_ms,
        }, Effect::Dialog { title, content }, Effect::Validate { fields }] => {
            assert_eq!((first, second), (&json!("/orders"), &json!("Ada")));
            assert_eq!((message.as_str(), *duration_ms), ("saved", 3000.0));
            assert_eq!((title.as_str(), content.as_str()), ("T", "C"));
            assert_eq!(fields, &["name", "email"]);
        }
        effects => panic!("{effects:?}"),
    }
}

#[test]
fn stops_at_the_first_action_that_fails() {
    let set = |path: &str| json!({"setState": {"path": path, "value": 1}});
    for (action, code) in [
        (json!({"teleport": {}}), ErrorCode::UnknownAction),
        (json!({}), ErrorCode::UnknownAction),
        (json!(null), ErrorCode::UnknownAction),
        (json!({"sequence": {}}), ErrorCode::Validation),
        (json!({"showSnackbar": {}}), ErrorCode::Validation),
        (json!({"setState": "a"}), ErrorCode::Validation),
        (set(""), ErrorCode::InvalidState),
        (set("a.__proto__.b"), ErrorCode::InvalidState),
        (set("$data.orders.rows"), ErrorCode::InvalidState),
        (set("state.$data"), ErrorCode::InvalidState),
    ] {
        let mut runtime = runtime(json!({}), Host::new());
        let report = runtime.run(&json!([set("before"), action, set("after")]), None);
        assert_eq!(report.error.map(|error| error.code), Some(code), "{action}");
        assert_eq!(runtime.state().value(), &json!({"before": 1}), "{action}");
    }
}

#[test]
fn a_mutation_tells_the_document_how_it_goes() {
    let mut runtime = runtime(
        json!({"form": {"name": "Ada"}, "error": "old"}),
        everything(),
    );
    let save = json!({"mutate": {
        "operation": "update", "collection": "users", "id": {"$bind": "event.id"},
        "payload": {"name": {"$expr": {"$bind": "state.form.name"}}, "none": {"$bind": "event.x"}},
        "version": 3, "statusPath": "status", "errorPath": "error", "fieldErrorsPath": "fields",
        "resultPath": "saved",
        "onSuccess": {"setState": {"path": "after", "value": {"$bind": "event.version"}}},
        "onError": {"setState": {"path": "after", "value": {"$bind": "event.error"}}},
    }});
    let event = json!({"id": 7});

    let pending = requested(runtime.run(&save, Some(&event)));
    let request = json!({"operation": "update", "collection": "users", "id": 7,
                         "payload": {"name": "Ada"}, "version": 3});
    assert_eq!(pending.request().to_value(), request);
    let waiting = json!({"form": {"name": "Ada"}, "status": "loading", "fields": {}});
    assert_eq!(runtime.state().value(), &waiting);

    let error = HostError::new("The name is taken")
        .with_code("conflict")
        .with_field("name", "taken");
    let effects = runtime.settle(pending, Err(error.clone()));
    let (response, messages) = told(&effects);
    assert_eq!(response.outcome, Err(error));
    assert_eq!(
        (response.kind, &response.request),
        (RequestKind::Mutate, &Some(request))
    );
    assert_eq!(messages, ["The name is taken"]);
    assert_eq!(
        runtime.state().value(),
        &json!({"form": {"name": "Ada"}, "status": "error", "fields": {"name": "taken"},
                "error": "The name is taken", "after": "The name is taken"})
    );

    let pending = requested(runtime.run(&save, Some(&event)));
    let effects = runtime.settle(pending, Ok(json!({"id": 7, "version": 4})));
    assert_eq!(told(&effects).1, [""; 0]);
    assert_eq!(
        runtime.state().value(),
        &json!({"form": {"name": "Ada"}, "status": "success", "fields": {},
                "saved": {"id": 7, "version": 4}, "after": 4})
    );
}

#[test]
fn a_command_writes_the_field_errors_of_a_refusal() {
    let mut runtime = runtime(json!({"fields": {"old": "stale"}}), everything());
    let save = json!({"command": {"name": "contact.save", "fieldErrorsPath": "fields"}});

    let pending = requested(runtime.run(&save, None));
    assert_eq!(runtime.state().value(), &json!({"fields": {}}));
    let error = HostError::new("The email is taken").with_field("email", "taken");
    runtime.settle(pending, Err(error));
    assert_eq!(
        runtime.state().value(),
        &json!({"fields": {"email": "taken"}})
    );

    let pending = requested(runtime.run(&save, None));
    assert_eq!(runtime.state().value(), &json!({"fields": {}}));
    runtime.settle(pending, Ok(Value::Null));
    assert_eq!(runtime.state().value(), &json!({"fields": {}}));
}

#[test]
fn a_request_that_cannot_be_made_fails_like_one_that_was_refused() {
    let failing = |kind: &str, config: Value, host: Host| -> (String, Value) {
        let mut runtime = runtime(json!({}), host);
        let mut action = json!({ kind: config });
        action[kind]["statusPath"] = "status".into();
        action[kind]["onError"] =
            json!({"setState": {"path": "told", "value": {"$bind": "event.error"}}});
        let report = runtime.run(&action, None);
        assert!(report.is_ok(), "{report:?}");
        let (response, messages) = told(&report.effects);
        let message = response.outcome.clone().expect_err("it fails").message;
        assert_eq!(messages, [message.as_str()]);
        assert_eq!(runtime.state().value()["told"], message.as_str());
        (message, runtime.state().value()["status"].clone())
    };
    let transition = json!({"operation": "transition", "collection": "c", "id": 1});
    for (kind, config, host, expected) in [
        (
            "mutate",
            json!({"operation": "create", "collection": "c"}),
            Host::new(),
            "are off",
        ),
        ("command", json!({"name": "run"}), Host::new(), "are off"),
        ("download", json!({"url": "/f"}), Host::new(), "are off"),
        (
            "mutate",
            json!({"operation": "delete", "collection": "c"}),
            everything(),
            "requires an id",
        ),
        (
            "mutate",
            json!({"operation": "drop", "collection": "c"}),
            everything(),
            "operation",
        ),
        ("mutate", transition, everything(), "name of a transition"),
        (
            "command",
            json!({"name": {"$bind": "event.name"}}),
            everything(),
            "command.name",
        ),
        ("download", json!({"url": 5}), everything(), "download.url"),
    ] {
        let (message, status) = failing(kind, config, host);
        assert!(message.contains(expected), "{message}");
        assert_eq!(status, "error");
    }
}

#[test]
fn a_refused_path_stops_the_action_before_the_host_hears_of_it() {
    for (kind, field) in [
        ("mutate", "statusPath"),
        ("mutate", "fieldErrorsPath"),
        ("command", "resultPath"),
        ("download", "errorPath"),
        ("api", "dataSource"),
    ] {
        let mut config = json!({"operation": "create", "collection": "c", "name": "n",
                                "url": "https://api.example.com/", "method": "GET"});
        config[field] = "$data.orders.rows".into();
        let mut runtime = runtime(json!({}), everything());
        let report = runtime.run(&json!({ kind: config }), None);
        let error = report.error.expect("it is refused");
        assert_eq!(error.code, ErrorCode::InvalidState, "{kind}.{field}");
        assert!(report.effects.is_empty());
        assert_eq!(runtime.state().value(), &json!({}));
    }
}

#[test]
fn an_action_that_follows_an_answer_fails_on_its_own() {
    let mut runtime = runtime(json!({}), everything());
    let action = json!({"command": {"name": "run", "statusPath": "status",
                                    "onSuccess": {"teleport": {}}}});
    let pending = requested(runtime.run(&action, None));
    let effects = runtime.settle(pending, Ok(Value::Null));
    assert_eq!(told(&effects).0.outcome, Ok(Value::Null));
    match effects.last() {
        Some(Effect::ActionFailed(error)) => assert_eq!(error.code, ErrorCode::UnknownAction),
        other => panic!("{other:?}"),
    }
    assert_eq!(runtime.state().value(), &json!({"status": "success"}));
}

#[test]
fn loads_a_data_source_again_only_when_its_query_changed() {
    let mut runtime = runtime(json!({"page": 1}), everything());
    let pending = only_request(runtime.load_sources());
    let Request::Query(request) = pending.request() else {
        panic!("a query, and not {pending:?}");
    };
    // A data source belongs to no node, so it reads the state and the session only.
    let query = json!({"collection": "orders", "page": 1, "owner": "u1"});
    assert_eq!(
        (request.source.as_str(), &request.query),
        ("orders", &query)
    );
    assert_eq!(
        runtime.state().get("$data.orders.status"),
        Some(&json!("loading"))
    );

    assert!(
        runtime.load_sources().is_empty(),
        "the same query is on its way"
    );
    assert!(runtime
        .settle(pending, Ok(json!({"rows": [{"id": 1}], "total": 9})))
        .is_empty());
    let envelope = json!({"status": "success", "rows": [{"id": 1}], "total": 9, "error": null});
    assert_eq!(runtime.state().get("$data.orders"), Some(&envelope));
    let rows = runtime
        .scope()
        .resolve("data.orders")
        .map(|rows| rows.into_owned());
    assert_eq!(rows, Some(json!([{"id": 1}])));

    runtime.state_mut().set("other", json!(1)).unwrap();
    assert!(
        runtime.load_sources().is_empty(),
        "the query reads nothing that changed"
    );
    runtime.state_mut().set("page", json!(2)).unwrap();
    let second = only_request(runtime.load_sources());
    runtime.state_mut().set("page", json!(3)).unwrap();
    let third = only_request(runtime.load_sources());

    // The answers arrive in the other order. The older one changes nothing.
    assert!(runtime.settle(third, Ok(json!({"rows": [3]}))).is_empty());
    assert!(runtime.settle(second, Ok(json!({"rows": [2]}))).is_empty());
    assert_eq!(runtime.state().get("$data.orders.rows"), Some(&json!([3])));
    assert_eq!(runtime.state().get("$data.orders.total"), None);
}

#[test]
fn a_query_that_fails_keeps_the_rows_and_says_why() {
    let mut runtime = runtime(json!({}), everything());
    let first = only_request(runtime.load_sources());
    runtime.settle(first, Ok(json!({"rows": [1], "total": 1})));

    let refresh = json!({"query": {"target": "orders",
        "onSuccess": {"setState": {"path": "seen", "value": null}},
        "onError": {"setState": {"path": "why", "value": {"$bind": "event.error"}}}}});
    let error = HostError::new("The server is away").with_code("network");
    for (outcome, code, message) in [
        (Err(error), "network", "The server is away"),
        (
            Ok(json!({"rows": 5})),
            "server",
            "The answer of a query must hold a list of rows",
        ),
        (
            Ok(json!([1])),
            "server",
            "The answer of a query must be an object",
        ),
    ] {
        let pending = requested(runtime.run(&refresh, None));
        let effects = runtime.settle(pending, outcome);
        assert_eq!(told(&effects).1, [message]);
        let envelope = json!({"status": "error", "rows": [1], "total": 1,
                              "error": {"code": code, "message": message}});
        assert_eq!(runtime.state().get("$data.orders"), Some(&envelope));
        assert_eq!(runtime.state().get("why"), Some(&json!(message)));
    }

    let pending = requested(runtime.run(&refresh, None));
    runtime.settle(pending, Ok(json!({"rows": [2]})));
    assert_eq!(runtime.state().get("seen"), Some(&json!([2])));
}

#[test]
fn actions_that_wait_for_a_replaced_run_follow_the_latest_one() {
    let mut runtime = runtime(json!({}), everything());
    let then_set = |path: &str| {
        json!({"query": {"target": "orders",
                         "onSuccess": {"setState": {"path": path, "value": null}}}})
    };
    let first = requested(runtime.run(&then_set("a"), None));
    let second = requested(runtime.run(&then_set("b"), None));
    assert!(runtime.settle(first, Ok(json!({"rows": [1]}))).is_empty());
    runtime.settle(second, Ok(json!({"rows": [2]})));
    assert_eq!(runtime.state().get("a"), Some(&json!([2])));
    assert_eq!(runtime.state().get("b"), Some(&json!([2])));

    let third = requested(runtime.run(&then_set("c"), None));
    runtime.cancel(third);
    let fourth = only_request(runtime.load_sources());
    assert!(runtime.settle(fourth, Ok(json!({"rows": [4]}))).is_empty());
    assert_eq!(
        runtime.state().get("c"),
        None,
        "what waited for a cancelled run is given up"
    );
}

#[test]
fn a_query_reaches_only_a_declared_source_and_only_when_it_is_on() {
    for (target, host, expected) in [
        (json!("orders"), Host::new(), "are off"),
        (json!("fixed"), everything(), "not a $query data source"),
        (json!("nobody"), everything(), "not a $query data source"),
        (json!(""), everything(), "name of a data source"),
        (
            json!({"$bind": "event.x"}),
            everything(),
            "name of a data source",
        ),
    ] {
        let mut runtime = runtime(json!({}), host);
        let report = runtime.run(&json!({"query": {"target": target}}), None);
        let message = &told(&report.effects).1[0];
        assert!(message.contains(expected), "{message}");
        assert_eq!(runtime.state().value(), &json!({}));
    }
    assert!(runtime(json!({}), Host::new()).load_sources().is_empty());
}

#[test]
fn an_api_call_reaches_only_the_hosts_that_are_allowed() {
    let call = |url: &str| json!({"api": {"url": url, "method": "POST", "body": {"a": 1}, "dataSource": "answer"}});
    let mut runtime = runtime(json!({}), everything().with_max_api_calls(2));
    let pending = requested(runtime.run(&call("https://api.example.com/v1"), None));
    let request = json!({"url": "https://api.example.com/v1", "method": "POST", "body": {"a": 1}});
    assert_eq!(pending.request().to_value(), request);
    let effects = runtime.settle(pending, Ok(json!([1])));
    assert_eq!(told(&effects).0.kind, RequestKind::Api);
    assert_eq!(runtime.state().value(), &json!({"answer": [1]}));

    for url in [
        "https://evil.example/",
        "/v1",
        "//api.example.com/",
        "file:///etc/passwd",
    ] {
        let report = runtime.run(&call(url), None);
        assert!(told(&report.effects).0.outcome.is_err(), "{url}");
    }

    // A call counts until it is settled, cancelled or dropped.
    let url = "https://api.example.com/";
    let first = requested(runtime.run(&call(url), None));
    let second = requested(runtime.run(&call(url), None));
    assert!(told(&runtime.run(&call(url), None).effects).1[0].contains("Too many"));
    runtime.cancel(first);
    drop(second);
    let first = requested(runtime.run(&call(url), None));
    let second = requested(runtime.run(&call(url), None));
    runtime.settle(first, Err(HostError::new("no")));
    runtime.settle(second, Ok(Value::Null));

    let mut off = self::runtime(json!({}), Host::new());
    assert!(told(&off.run(&call(url), None).effects).1[0].contains("are off"));
}

#[test]
fn an_address_without_a_host_goes_to_the_origin_of_the_host() {
    let call = |url: &str| json!({"api": {"url": url, "method": "GET"}});
    let host = everything().with_api_origin("https://api.example.com/");
    let mut allowed = runtime(json!({}), host.clone());
    let pending = requested(allowed.run(&call("/v1/orders?x=1"), None));
    assert_eq!(
        pending.request().to_value()["url"],
        "https://api.example.com/v1/orders?x=1"
    );
    for url in ["//evil.example/", "v1/orders", "/\\evil.example/"] {
        let report = allowed.run(&call(url), None);
        assert!(told(&report.effects).0.outcome.is_err(), "{url}");
    }

    let mut other = runtime(json!({}), host.with_api_origin("https://elsewhere.example"));
    assert!(told(&other.run(&call("/v1"), None).effects).1[0].contains("not one the host allows"));
}
