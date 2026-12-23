use serde_json::{Map, Number, Value};

use crate::check::{At, Checker, Kind, Problem};
use crate::error::{Error, ErrorCode};
use crate::expr::evaluate;
use crate::scope::{get_by_path, reserved_segment, Scope};

/// How deep actions may be nested. JSON text cannot nest them deeper than `serde_json` reads.
pub(crate) const MAX_ACTION_DEPTH: usize = 64;

/// The kinds of action, in the order an action with more than one of them is read.
pub(crate) const ACTION_KINDS: [&str; 12] = [
    "sequence",
    "if",
    "setState",
    "navigate",
    "api",
    "mutate",
    "command",
    "download",
    "query",
    "showSnackbar",
    "showDialog",
    "validate",
];

/// The kind of `action`, and what it holds under it.
pub(crate) fn kind_of(action: &Value) -> Option<(&'static str, &Value)> {
    ACTION_KINDS
        .into_iter()
        .find_map(|kind| Some((kind, action.as_object()?.get(kind)?)))
}

/// Finds what in `action` does not have the shape of an action of `spec/semantics/actions.md`.
/// An empty list means it is one. Whether it may run is decided when it runs.
pub fn validate_action(action: &Value) -> Vec<Problem> {
    let mut checker = Checker::default();
    check_action(action, &At::START, 1, &mut checker);
    checker.into_problems()
}

fn check_action(action: &Value, at: &At<'_>, depth: usize, checker: &mut Checker) {
    if checker.is_full() {
        return;
    }
    if depth > MAX_ACTION_DEPTH {
        let message = format!("The actions are nested deeper than {MAX_ACTION_DEPTH} levels.");
        checker.report(at, message);
        return;
    }
    let Some((kind, config)) = kind_of(action) else {
        let kinds = ACTION_KINDS.join(", ");
        checker.report(at, format!("An action must hold one of: {kinds}."));
        return;
    };
    let at = &at.key(kind);
    if kind == "sequence" {
        match config.as_array() {
            Some(actions) => {
                for (index, action) in actions.iter().enumerate() {
                    check_action(action, &at.index(index), depth + 1, checker);
                }
            }
            None => checker.report(at, "This must be a list of actions."),
        }
        return;
    }
    let Some(config) = checker.object(config, at) else {
        return;
    };

    let mut follow_ups = &["onSuccess", "onError"][..];
    match kind {
        "if" => {
            checker.required(config, "condition", Kind::Object, at);
            if !config.contains_key("then") {
                checker.report(&at.key("then"), "This is missing. It must be an action.");
            }
            follow_ups = &["then", "else"];
        }
        "setState" => {
            checker.required(config, "path", Kind::Text, at);
            if !config.contains_key("value") {
                checker.report(&at.key("value"), "This is missing.");
            }
        }
        "navigate" => match config.get("route") {
            Some(Value::String(_) | Value::Object(_)) => {}
            _ => checker.report(&at.key("route"), "This must be a string or an object."),
        },
        "api" => {
            checker.required(config, "url", Kind::Text, at);
            match config.get("method") {
                Some(method) => checker.one_of(method, &Method::NAMES, &at.key("method")),
                None => checker.report(&at.key("method"), "This is missing."),
            }
            checker.optional(config, "body", Kind::Object, at);
            checker.optional(config, "dataSource", Kind::Text, at);
        }
        "mutate" => {
            match config.get("operation") {
                Some(name) => checker.one_of(name, &Operation::NAMES, &at.key("operation")),
                None => checker.report(&at.key("operation"), "This is missing."),
            }
            resolvable(checker, config, "collection", &[Kind::Text], true, at);
            resolvable(
                checker,
                config,
                "id",
                &[Kind::Text, Kind::Number],
                false,
                at,
            );
            resolvable(checker, config, "payload", &[Kind::Object], false, at);
            resolvable(checker, config, "transition", &[Kind::Text], false, at);
            resolvable(checker, config, "version", &[Kind::Number], false, at);
        }
        "command" => {
            resolvable(checker, config, "name", &[Kind::Text], true, at);
            resolvable(checker, config, "payload", &[Kind::Object], false, at);
        }
        "download" => {
            resolvable(checker, config, "url", &[Kind::Text], true, at);
            resolvable(checker, config, "filename", &[Kind::Text], false, at);
        }
        "query" => {
            checker.required(config, "target", Kind::Text, at);
        }
        "showSnackbar" => {
            checker.required(config, "message", Kind::Text, at);
            checker.optional(config, "duration", Kind::Number, at);
        }
        "showDialog" => {
            checker.required(config, "title", Kind::Text, at);
            checker.required(config, "content", Kind::Text, at);
        }
        _ => {
            let fields = checker.required(config, "fields", Kind::List, at);
            let fields = fields.and_then(Value::as_array).into_iter().flatten();
            let at = at.key("fields");
            for (index, field) in fields.enumerate() {
                if !field.is_string() {
                    checker.report(&at.index(index), "This must be a string.");
                }
            }
        }
    }

    if matches!(kind, "mutate" | "command" | "download") {
        for key in ["resultPath", "errorPath", "fieldErrorsPath", "statusPath"] {
            checker.optional(config, key, Kind::Text, at);
        }
    }
    if matches!(kind, "if" | "mutate" | "command" | "download" | "query") {
        for key in follow_ups {
            if let Some(action) = config.get(*key) {
                check_action(action, &at.key(key), depth + 1, checker);
            }
        }
    }
}

/// A field that holds a value of one of `kinds`, a `{"$bind": ...}` or an `{"$expr": ...}`.
fn resolvable(
    checker: &mut Checker,
    config: &Map<String, Value>,
    key: &str,
    kinds: &[Kind],
    is_required: bool,
    at: &At<'_>,
) {
    let at = at.key(key);
    match config.get(key) {
        Some(value) => {
            let is_bound = value.get("$bind").is_some_and(Value::is_string);
            let is_computed = value.get("$expr").is_some();
            if !is_bound && !is_computed && !kinds.iter().any(|kind| kind.holds(value)) {
                let names: Vec<_> = kinds.iter().map(|kind| kind.name()).collect();
                let names = names.join(" or ");
                checker.report(&at, format!("This must be {names}, a $bind or an $expr."));
            }
        }
        None if is_required => checker.report(&at, "This is missing."),
        None => {}
    }
}

/// The state path an action holds in `field`, or `None` when it names none there.
///
/// A document writes no path in the `$data` envelope, which the runtime owns, and none through a
/// reserved segment. The action is refused before it writes anything or reaches the host.
pub(crate) fn state_path(
    kind: &str,
    config: &Map<String, Value>,
    field: &str,
) -> Result<Option<String>, Error> {
    let refuse = |reason: String| {
        let message = format!("{kind}.{field} {reason}");
        Err(Error::new(ErrorCode::InvalidState, message))
    };
    let path = match config.get(field) {
        Some(Value::String(path)) if !path.is_empty() => path,
        // Only `setState` cannot do without its path.
        None | Some(Value::Null) if kind != "setState" => return Ok(None),
        Some(Value::String(_)) if kind != "setState" => return Ok(None),
        _ => return refuse("must be a state path that is not empty.".into()),
    };
    // A path may start with its scope, as a binding does (ADR-0028).
    let in_state = path.strip_prefix("state.").unwrap_or(path);
    if in_state.is_empty() {
        return refuse("must be a state path that is not empty.".into());
    }
    if in_state == "$data" || in_state.starts_with("$data.") {
        return refuse(format!(
            "\"{path}\" is in the $data envelope, which a document reads and never writes."
        ));
    }
    if let Some(segment) = reserved_segment(path) {
        return refuse(format!(
            "\"{path}\" names \"{segment}\", which is not a key of the model."
        ));
    }
    Ok(Some(in_state.to_owned()))
}

/// The value a `$bind` gives while an action runs: `event`, or a path below it.
pub(crate) fn event_value<'v>(path: &Value, event: Option<&'v Value>) -> Option<&'v Value> {
    match path.as_str()? {
        "event" => event,
        path => get_by_path(event?, path.strip_prefix("event.")?),
    }
}

/// `value` with every `$bind` and `$expr` in it resolved.
pub(crate) fn resolve_value(
    value: &Value,
    event: Option<&Value>,
    scope: &Scope<'_>,
) -> Option<Value> {
    match value {
        Value::Object(fields) => {
            if let Some(path @ Value::String(_)) = fields.get("$bind") {
                return event_value(path, event).cloned();
            }
            if let Some(expr) = fields.get("$expr") {
                return evaluate(expr, scope).map(std::borrow::Cow::into_owned);
            }
            let resolve = |(key, value): (&String, &Value)| {
                Some((key.clone(), resolve_value(value, event, scope)?))
            };
            Some(Value::Object(fields.iter().filter_map(resolve).collect()))
        }
        Value::Array(items) => {
            let resolve = |item| resolve_value(item, event, scope).unwrap_or(Value::Null);
            Some(Value::Array(items.iter().map(resolve).collect()))
        }
        plain => Some(plain.clone()),
    }
}

/// Which kind of request the host is asked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RequestKind {
    /// A business write.
    Mutate,
    /// A command of the host.
    Command,
    /// A file for the person.
    Download,
    /// The rows of a data source.
    Query,
    /// An HTTP call.
    Api,
}

/// Something only the host can do. The runtime reaches no network and no file by itself.
#[derive(Debug, Clone, PartialEq)]
pub enum Request {
    /// A business write.
    Mutate(MutationRequest),
    /// A command of the host.
    Command(CommandRequest),
    /// A file for the person.
    Download(DownloadRequest),
    /// The rows of a data source.
    Query(QueryRequest),
    /// An HTTP call to a host name the host of the document allows.
    Api(ApiRequest),
}

impl Request {
    /// The kind of the request.
    pub fn kind(&self) -> RequestKind {
        match self {
            Self::Mutate(_) => RequestKind::Mutate,
            Self::Command(_) => RequestKind::Command,
            Self::Download(_) => RequestKind::Download,
            Self::Query(_) => RequestKind::Query,
            Self::Api(_) => RequestKind::Api,
        }
    }

    /// The request as JSON, with the field names of the other runtimes.
    pub fn to_value(&self) -> Value {
        let text = |text: &String| Some(Value::from(text.as_str()));
        let object = |fields: &Option<Map<String, Value>>| fields.clone().map(Value::Object);
        let fields = match self {
            Self::Mutate(it) => vec![
                ("operation", Some(it.operation.as_str().into())),
                ("collection", text(&it.collection)),
                ("id", it.id.clone()),
                ("payload", object(&it.payload)),
                ("transition", it.transition.as_ref().and_then(text)),
                ("version", it.version.clone().map(Value::Number)),
            ],
            Self::Command(it) => vec![("name", text(&it.name)), ("payload", object(&it.payload))],
            Self::Download(it) => vec![
                ("url", text(&it.url)),
                ("filename", it.filename.as_ref().and_then(text)),
            ],
            Self::Query(it) => vec![
                ("target", text(&it.source)),
                ("query", Some(it.query.clone())),
            ],
            Self::Api(it) => vec![
                ("url", text(&it.url)),
                ("method", Some(it.method.as_str().into())),
                ("body", object(&it.body)),
            ],
        };
        let present = |(key, value): (&str, Option<Value>)| Some((key.to_owned(), value?));
        Value::Object(fields.into_iter().filter_map(present).collect())
    }
}

/// What a business write does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Operation {
    /// Makes a record.
    Create,
    /// Changes a record.
    Update,
    /// Removes a record.
    Delete,
    /// Moves a record to another state of its workflow.
    Transition,
}

impl Operation {
    const NAMES: [&'static str; 4] = ["create", "update", "delete", "transition"];

    /// The name a document uses.
    pub const fn as_str(self) -> &'static str {
        Self::NAMES[self as usize]
    }

    fn read(name: Option<&Value>) -> Option<Self> {
        let all = [Self::Create, Self::Update, Self::Delete, Self::Transition];
        all.into_iter()
            .find(|it| Some(it.as_str()) == name.and_then(Value::as_str))
    }
}

/// A business write.
#[derive(Debug, Clone, PartialEq)]
pub struct MutationRequest {
    /// What it does.
    pub operation: Operation,
    /// The collection of the record.
    pub collection: String,
    /// The record, a string or a number. Only `create` can do without one.
    pub id: Option<Value>,
    /// The values to write.
    pub payload: Option<Map<String, Value>>,
    /// The name of the transition.
    pub transition: Option<String>,
    /// The version of the record the person saw, to refuse a write over a newer one.
    pub version: Option<Number>,
}

/// A command of the host.
#[derive(Debug, Clone, PartialEq)]
pub struct CommandRequest {
    /// The name of the command.
    pub name: String,
    /// What the command receives.
    pub payload: Option<Map<String, Value>>,
}

/// A file for the person. The host decides which addresses and names it accepts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DownloadRequest {
    /// The address of the file, as the document gives it.
    pub url: String,
    /// The name the document suggests.
    pub filename: Option<String>,
}

/// The rows of a data source. Answer with `{"rows": [...], "total": 12}`.
#[derive(Debug, Clone, PartialEq)]
pub struct QueryRequest {
    /// The name of the data source.
    pub source: String,
    /// The query with its bindings resolved: `collection`, `filters`, `sort`, `page`, ...
    pub query: Value,
}

/// The method of an HTTP call.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Method {
    /// `GET`
    Get,
    /// `POST`
    Post,
    /// `PUT`
    Put,
    /// `DELETE`
    Delete,
}

impl Method {
    const NAMES: [&'static str; 4] = ["GET", "POST", "PUT", "DELETE"];

    /// The name HTTP uses.
    pub const fn as_str(self) -> &'static str {
        Self::NAMES[self as usize]
    }

    fn read(name: Option<&Value>) -> Option<Self> {
        let all = [Self::Get, Self::Post, Self::Put, Self::Delete];
        all.into_iter()
            .find(|it| Some(it.as_str()) == name.and_then(Value::as_str))
    }
}

/// An HTTP call that sends and receives JSON.
///
/// The runtime checked the host name against the list of the host. The one that makes the call
/// must not follow a redirect to another host, and must bound the time and the size of the
/// answer.
#[derive(Debug, Clone, PartialEq)]
pub struct ApiRequest {
    /// The address, with `http` or `https`.
    pub url: String,
    /// The method.
    pub method: Method,
    /// The JSON to send.
    pub body: Option<Map<String, Value>>,
}

/// Reads the fields of an action that goes to the host, resolved for `event` and `scope`.
struct Fields<'f> {
    kind: &'static str,
    config: &'f Map<String, Value>,
    event: Option<&'f Value>,
    scope: &'f Scope<'f>,
}

impl Fields<'_> {
    fn get(&self, key: &str) -> Option<Value> {
        let value = resolve_value(self.config.get(key)?, self.event, self.scope)?;
        (!value.is_null()).then_some(value)
    }

    fn wrong(&self, key: &str, expected: &str) -> String {
        format!("\"{}.{key}\" must resolve to {expected}", self.kind)
    }

    fn text(&self, key: &str) -> Result<Option<String>, String> {
        match self.get(key) {
            None => Ok(None),
            Some(Value::String(text)) if !text.is_empty() => Ok(Some(text)),
            Some(_) => Err(self.wrong(key, "a non-empty string")),
        }
    }

    fn required_text(&self, key: &str) -> Result<String, String> {
        let text = self.text(key)?;
        text.ok_or_else(|| self.wrong(key, "a non-empty string"))
    }

    fn object(&self, key: &str) -> Result<Option<Map<String, Value>>, String> {
        match self.get(key) {
            None => Ok(None),
            Some(Value::Object(fields)) => Ok(Some(fields)),
            Some(_) => Err(self.wrong(key, "an object")),
        }
    }

    fn number(&self, key: &str) -> Result<Option<Number>, String> {
        match self.get(key) {
            None => Ok(None),
            Some(Value::Number(number)) => Ok(Some(number)),
            Some(_) => Err(self.wrong(key, "a finite number")),
        }
    }

    fn id(&self) -> Result<Option<Value>, String> {
        match self.get("id") {
            Some(Value::String(id)) if id.is_empty() => {
                Err(self.wrong("id", "a non-empty string or number"))
            }
            None => Ok(None),
            Some(id @ (Value::String(_) | Value::Number(_))) => Ok(Some(id)),
            Some(_) => Err(self.wrong("id", "a non-empty string or number")),
        }
    }
}

/// The request of a `mutate`, `command` or `download` action, or why there is none.
pub(crate) fn build_request(
    kind: &'static str,
    config: &Map<String, Value>,
    event: Option<&Value>,
    scope: &Scope<'_>,
) -> Result<Request, String> {
    let fields = Fields {
        kind,
        config,
        event,
        scope,
    };
    Ok(match kind {
        "mutate" => {
            let operation = Operation::read(config.get("operation"))
                .ok_or_else(|| fields.wrong("operation", &Operation::NAMES.join(", ")))?;
            let request = MutationRequest {
                operation,
                collection: fields.required_text("collection")?,
                id: fields.id()?,
                payload: fields.object("payload")?,
                transition: fields.text("transition")?,
                version: fields.number("version")?,
            };
            if operation != Operation::Create && request.id.is_none() {
                return Err(format!("\"mutate.{}\" requires an id", operation.as_str()));
            }
            if operation == Operation::Transition && request.transition.is_none() {
                return Err("\"mutate.transition\" requires the name of a transition".into());
            }
            Request::Mutate(request)
        }
        "command" => Request::Command(CommandRequest {
            name: fields.required_text("name")?,
            payload: fields.object("payload")?,
        }),
        _ => Request::Download(DownloadRequest {
            url: fields.required_text("url")?,
            filename: fields.text("filename")?,
        }),
    })
}

/// The request of an `api` action, or why there is none. `origin` stands before an address
/// without a host. `hosts` are the host names the call may reach: exact ones, and
/// `*.example.com` for a name and every name below it.
pub(crate) fn build_api_request(
    config: &Map<String, Value>,
    origin: Option<&str>,
    hosts: &[String],
) -> Result<ApiRequest, String> {
    let url = config
        .get("url")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let url = match origin {
        // `//example.com` names a host, so it is no path of the origin.
        Some(origin) if url.starts_with('/') && !url.starts_with("//") => {
            format!("{}{url}", origin.trim_end_matches('/'))
        }
        _ => url.to_owned(),
    };
    let host = host_of(&url)?;
    if hosts.is_empty() {
        return Err("\"api\" actions are off: the host allows no host name".into());
    }
    if !hosts.iter().any(|entry| allows(entry, &host)) {
        return Err(format!("API host \"{host}\" is not one the host allows"));
    }
    let method = Method::read(config.get("method"))
        .ok_or_else(|| format!("\"api.method\" must be one of {}", Method::NAMES.join(", ")))?;
    let body = match config.get("body") {
        None | Some(Value::Null) => None,
        Some(Value::Object(body)) => Some(body.clone()),
        Some(_) => return Err("\"api.body\" must be an object".into()),
    };
    Ok(ApiRequest { url, method, body })
}

fn allows(entry: &str, host: &str) -> bool {
    let entry = entry.to_ascii_lowercase();
    match entry.strip_prefix("*.") {
        Some("") => false,
        Some(domain) => {
            let below = host.strip_suffix(domain);
            below.is_some_and(|name| name.is_empty() || name.ends_with('.'))
        }
        None => host == entry,
    }
}

/// The host name of an address in lower case, with its port when that is not the usual one.
///
/// It reads only the plain form of an address. Two programs can read an unusual one, with a
/// user name, a backslash or a space in it, as two different hosts, so such an address is
/// refused.
fn host_of(url: &str) -> Result<String, String> {
    let invalid = || format!("Invalid API URL: {url}");
    if url.contains(|c: char| c == '\\' || c.is_whitespace() || c.is_control()) {
        return Err(invalid());
    }
    let (scheme, rest) = url.split_once("://").ok_or_else(invalid)?;
    let usual_port = match scheme.to_ascii_lowercase().as_str() {
        "http" => "80",
        "https" => "443",
        other => return Err(format!("Unsupported API URL scheme: {other}")),
    };
    let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = rest[..end].to_ascii_lowercase();
    let (name, port) = match authority.split_once(':') {
        Some((name, port)) => (name, Some(port)),
        None => (authority.as_str(), None),
    };
    let is_name = |byte: u8| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-');
    let is_port = |port: &str| !port.is_empty() && port.bytes().all(|byte| byte.is_ascii_digit());
    if name.is_empty() || !name.bytes().all(is_name) || !port.is_none_or(is_port) {
        return Err(invalid());
    }
    Ok(match port {
        Some(port) if port != usual_port => authority,
        _ => name.to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_the_host_of_a_plain_address_only() {
        for (url, host) in [
            ("https://api.example.com/v1?x=1", Some("api.example.com")),
            ("HTTPS://API.example.com", Some("api.example.com")),
            ("https://api.example.com:443/", Some("api.example.com")),
            ("http://api.example.com:8080/", Some("api.example.com:8080")),
            (
                "https://api.example.com#@evil.example",
                Some("api.example.com"),
            ),
            ("https://api.example.com@evil.example/", None),
            ("https://evil.example\\@api.example.com/", None),
            ("https://evil.example\t.api.example.com/", None),
            ("https://[::1]/", None),
            ("https:///path", None),
            ("//api.example.com/", None),
            ("/v1/orders", None),
            ("file:///etc/passwd", None),
            ("javascript:alert(1)", None),
        ] {
            assert_eq!(host_of(url).ok().as_deref(), host, "{url}");
        }
    }

    #[test]
    fn allows_an_exact_name_or_the_names_below_a_domain() {
        for (entry, host, is_allowed) in [
            ("api.example.com", "api.example.com", true),
            ("api.example.com", "x.api.example.com", false),
            ("api.example.com", "api.example.com:8080", false),
            ("*.example.com", "example.com", true),
            ("*.example.com", "a.b.example.com", true),
            ("*.example.com", "evilexample.com", false),
            ("*.example.com", "example.com.evil.test", false),
        ] {
            assert_eq!(allows(entry, host), is_allowed, "{entry} {host}");
        }
    }

    #[test]
    fn names_what_is_wrong_with_an_action() {
        let paths = |action: Value| -> Vec<String> {
            let problems = validate_action(&action);
            problems.into_iter().map(|problem| problem.path).collect()
        };
        assert_eq!(
            paths(json!({"setState": {"path": "a", "value": null}})),
            [""; 0]
        );
        assert_eq!(paths(json!({"teleport": {}})), [""]);
        assert_eq!(paths(json!("navigate")), [""]);
        assert_eq!(
            paths(json!({"setState": {"path": 1}})),
            ["setState.path", "setState.value"]
        );
        assert_eq!(
            paths(json!({"sequence": [
                {"mutate": {"operation": "drop", "collection": {"$bind": "event.c"}, "id": true,
                            "onError": {"showSnackbar": {}}}},
                {"if": {"condition": {"literal": 1}, "then": {"api": {"url": "x", "method": "PATCH"}}}},
            ]})),
            [
                "sequence[0].mutate.operation",
                "sequence[0].mutate.id",
                "sequence[0].mutate.onError.showSnackbar.message",
                "sequence[1].if.then.api.method",
            ]
        );
    }
}
