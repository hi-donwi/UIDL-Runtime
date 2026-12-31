use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use serde_json::{json, Map, Value};

use crate::action::{
    build_api_request, build_request, event_value, kind_of, resolve_value, state_path,
    QueryRequest, Request, RequestKind, MAX_ACTION_DEPTH,
};
use crate::document::Document;
use crate::error::{Error, ErrorCode};
use crate::expr::{evaluate, is_met};
use crate::render::{Pass, Rendered, DEFAULT_MAX_NODES};
use crate::scope::{get_by_path, Scope};
use crate::state::State;
use crate::theme::Theme;

/// How long a message about a failure stays, in milliseconds.
const FAILURE_DURATION: f64 = 5000.0;

/// What the host of a document can do for it. Everything is off until the host turns it on: an
/// action that needs what is off fails, and its `onError` runs.
#[derive(Debug, Clone)]
pub struct Host {
    mutations: bool,
    commands: bool,
    downloads: bool,
    queries: bool,
    api_hosts: Vec<String>,
    api_origin: Option<String>,
    max_api_calls: usize,
}

impl Default for Host {
    fn default() -> Self {
        Self::new()
    }
}

impl Host {
    /// A host that does nothing for a document.
    pub fn new() -> Self {
        Self {
            mutations: false,
            commands: false,
            downloads: false,
            queries: false,
            api_hosts: Vec::new(),
            api_origin: None,
            max_api_calls: 6,
        }
    }

    /// The host answers [`Request::Mutate`].
    pub fn with_mutations(mut self) -> Self {
        self.mutations = true;
        self
    }

    /// The host answers [`Request::Command`].
    pub fn with_commands(mut self) -> Self {
        self.commands = true;
        self
    }

    /// The host answers [`Request::Download`].
    pub fn with_downloads(mut self) -> Self {
        self.downloads = true;
        self
    }

    /// The host answers [`Request::Query`].
    pub fn with_queries(mut self) -> Self {
        self.queries = true;
        self
    }

    /// The host answers [`Request::Api`] for these host names: exact ones such as
    /// `api.example.com`, and `*.example.com` for `example.com` and every name below it.
    pub fn with_api_hosts<S: Into<String>>(mut self, names: impl IntoIterator<Item = S>) -> Self {
        self.api_hosts = names.into_iter().map(Into::into).collect();
        self
    }

    /// Where an address without a host, such as `/v1/orders`, goes: `https://api.example.com`.
    /// A web page has its own origin for that; elsewhere such an address is refused without
    /// this. Its host name must be one of [`Host::with_api_hosts`] too.
    pub fn with_api_origin(mut self, origin: impl Into<String>) -> Self {
        self.api_origin = Some(origin.into());
        self
    }

    /// How many [`Request::Api`] may wait for their answer at once. It is 6 otherwise.
    pub fn with_max_api_calls(mut self, limit: usize) -> Self {
        self.max_api_calls = limit;
        self
    }
}

/// Why the host could not do what it was asked for.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct HostError {
    /// What a person reads.
    pub message: String,
    /// A stable code, when the host has one.
    pub code: Option<String>,
    /// A message for each field that is wrong.
    pub fields: BTreeMap<String, String>,
}

impl HostError {
    /// An error with a message only.
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            ..Self::default()
        }
    }

    /// The same error with a stable code.
    pub fn with_code(mut self, code: impl Into<String>) -> Self {
        self.code = Some(code.into());
        self
    }

    /// The same error with a message for the field `name`.
    pub fn with_field(mut self, name: impl Into<String>, message: impl Into<String>) -> Self {
        self.fields.insert(name.into(), message.into());
        self
    }

    fn fields_value(&self) -> Value {
        let fields = self.fields.iter();
        fields
            .map(|(name, message)| (name.clone(), Value::from(message.as_str())))
            .collect()
    }
}

/// Something for the host to do, in the order the runtime gives it.
#[derive(Debug)]
#[non_exhaustive]
pub enum Effect {
    /// Go to a route: a string, or an object with a name and params.
    Navigate(Value),
    /// Show a message for a moment.
    Snackbar {
        /// The message.
        message: String,
        /// How long it stays, in milliseconds.
        duration_ms: f64,
    },
    /// Show a dialog.
    Dialog {
        /// The title.
        title: String,
        /// The text.
        content: String,
    },
    /// Check these inputs and show what is wrong with them.
    Validate {
        /// The names of the inputs.
        fields: Vec<String>,
    },
    /// Do what is asked and give the answer to [`Runtime::settle`].
    Request(Pending),
    /// A request came to its end. The document has been told already.
    Responded(Response),
    /// An action that followed the answer of a request failed.
    ActionFailed(Error),
}

/// What became of an action.
#[derive(Debug)]
pub struct Report {
    /// Why the action stopped. What it did before that stays done.
    pub error: Option<Error>,
    /// What the host has to do.
    pub effects: Vec<Effect>,
}

impl Report {
    /// Whether the action ran to its end.
    pub fn is_ok(&self) -> bool {
        self.error.is_none()
    }
}

/// A request that waits for its answer. Give it to [`Runtime::settle`] with the answer, or to
/// [`Runtime::cancel`].
#[derive(Debug)]
#[must_use = "the document waits for the answer: pass it to `Runtime::settle` or `Runtime::cancel`"]
pub struct Pending(Box<(Request, Settling)>);

impl Pending {
    fn new(request: Request, settling: Settling) -> Self {
        Self(Box::new((request, settling)))
    }

    /// What the host is asked for.
    pub fn request(&self) -> &Request {
        &self.0 .0
    }
}

/// What is done with the answer of a request.
#[derive(Debug)]
enum Settling {
    /// `mutate`, `command` and `download`.
    Write { paths: Paths, follow: Box<Follow> },
    /// The run of a data source with this number.
    Query { source: String, run: u64 },
    /// `api`. The token counts the call for as long as the host holds it.
    Api {
        path: Option<String>,
        _call: Arc<()>,
    },
}

/// Where an action writes how its request goes.
#[derive(Debug)]
struct Paths {
    status: Option<String>,
    error: Option<String>,
    fields: Option<String>,
    result: Option<String>,
}

impl Paths {
    fn read(kind: &str, config: &Map<String, Value>) -> Result<Self, Error> {
        let path = |field| state_path(kind, config, field);
        Ok(Self {
            status: path("statusPath")?,
            error: path("errorPath")?,
            fields: if matches!(kind, "mutate" | "command") {
                path("fieldErrorsPath")?
            } else {
                None
            },
            result: path("resultPath")?,
        })
    }
}

/// The actions that follow the answer of a request.
#[derive(Debug)]
struct Follow {
    on_success: Option<Value>,
    on_error: Option<Value>,
    depth: usize,
}

impl Follow {
    fn read(config: &Map<String, Value>, depth: usize) -> Self {
        let action = |key| config.get(key).filter(|action| !action.is_null()).cloned();
        Self {
            on_success: action("onSuccess"),
            on_error: action("onError"),
            depth: depth + 1,
        }
    }
}

/// How a request ended.
#[derive(Debug, Clone, PartialEq)]
pub struct Response {
    /// The kind of the request.
    pub kind: RequestKind,
    /// The request, or `None` when the action did not give a whole one.
    pub request: Option<Value>,
    /// The answer, or why there is none. The rows of a query are in the state, so the answer
    /// of a query is `null` here.
    pub outcome: Result<Value, HostError>,
}

impl Response {
    /// The failure as an `onError` reads it through `{"$bind": "event.error"}`.
    fn failure(&self, error: &HostError) -> Value {
        let mut event = Map::new();
        event.insert("success".into(), false.into());
        if let Some(request) = &self.request {
            if let (RequestKind::Query, Some(target)) = (self.kind, request.get("target")) {
                event.insert("target".into(), target.clone());
            } else {
                event.insert("request".into(), request.clone());
            }
        }
        event.insert("error".into(), error.message.as_str().into());
        if let Some(code) = &error.code {
            event.insert("code".into(), code.as_str().into());
        }
        if !error.fields.is_empty() {
            event.insert("fields".into(), error.fields_value());
        }
        Value::Object(event)
    }
}

/// The runs of one data source. Only the latest one writes.
#[derive(Debug, Default)]
struct SourceRuns {
    latest: u64,
    /// The query of the latest run.
    query: Option<Value>,
    /// The actions that wait for the rows. Those of a run that was replaced wait for the next.
    waiting: Vec<Follow>,
}

/// One document that is shown: its state, what the host can do for it and what is on its way.
///
/// It is the whole of a document's behaviour without an event loop of its own. The host renders
/// it, passes events to [`Runtime::run`], does what the [`Effect`]s say and gives the answers to
/// [`Runtime::settle`], from any user interface toolkit and with any async runtime or none.
#[derive(Debug)]
pub struct Runtime {
    document: Document,
    state: State,
    session: Value,
    route: Value,
    theme: Option<Theme>,
    widgets: BTreeSet<String>,
    max_nodes: usize,
    host: Host,
    sources: BTreeMap<String, SourceRuns>,
    api_calls: Arc<()>,
}

impl Runtime {
    /// Starts `document` with the state it declares.
    pub fn new(document: Document) -> Self {
        let initial = document.as_value().get("state").cloned();
        Self {
            state: State::new(initial.unwrap_or_default()),
            document,
            session: Value::Null,
            route: Value::Null,
            theme: None,
            widgets: BTreeSet::new(),
            max_nodes: DEFAULT_MAX_NODES,
            host: Host::new(),
            sources: BTreeMap::new(),
            api_calls: Arc::new(()),
        }
    }

    /// What the document reads as `session`.
    pub fn with_session(mut self, session: Value) -> Self {
        self.session = session;
        self
    }

    /// What the document reads as `route`.
    pub fn with_route(mut self, route: Value) -> Self {
        self.route = route;
        self
    }

    /// The theme whose variants the nodes name in `themeRef`.
    pub fn with_theme(mut self, theme: Theme) -> Self {
        self.theme = Some(theme);
        self
    }

    /// What the host does for the document.
    pub fn with_host(mut self, host: Host) -> Self {
        self.host = host;
        self
    }

    /// Widget types of the host, beside [`WIDGET_TYPES`](crate::WIDGET_TYPES).
    pub fn with_widgets<S: Into<String>>(mut self, types: impl IntoIterator<Item = S>) -> Self {
        self.widgets = types.into_iter().map(Into::into).collect();
        self
    }

    /// How many nodes one [`Runtime::render`] may give. It is
    /// [`DEFAULT_MAX_NODES`](crate::DEFAULT_MAX_NODES) otherwise.
    pub fn with_max_nodes(mut self, limit: usize) -> Self {
        self.max_nodes = limit;
        self
    }

    /// The document.
    pub fn document(&self) -> &Document {
        &self.document
    }

    /// The state now.
    pub fn state(&self) -> &State {
        &self.state
    }

    /// The state, for a write of the host itself, such as a message that arrived.
    pub fn state_mut(&mut self) -> &mut State {
        &mut self.state
    }

    /// What a binding of the document reads now.
    pub fn scope(&self) -> Scope<'_> {
        Scope::new()
            .with_state(self.state.value())
            .with_session(&self.session)
            .with_route(&self.route)
            .with_sources(self.rows().collect())
    }

    /// The rows of each data source: those of the document, or those the host answered with.
    fn rows(&self) -> impl Iterator<Item = (&str, &Value)> {
        static NO_ROWS: Value = Value::Array(Vec::new());
        self.document.sources().filter_map(|(name, source)| {
            if source.is_array() {
                return Some((name, source));
            }
            source.get("$query")?;
            let landed = self.state.get(&format!("$data.{name}.rows"));
            Some((
                name,
                landed.filter(|rows| rows.is_array()).unwrap_or(&NO_ROWS),
            ))
        })
    }

    /// What the document shows now.
    ///
    /// # Errors
    ///
    /// `RENDER` when the document is larger or deeper than one pass may be. A single node that
    /// cannot be shown is left out and listed in [`Rendered::failures`] instead.
    pub fn render(&self) -> Result<Rendered<'_>, Error> {
        let pass = Pass {
            document: &self.document,
            theme: self.theme.as_ref(),
            host_widgets: &self.widgets,
            max_nodes: self.max_nodes,
        };
        pass.render(&self.scope())
    }

    /// Runs an action, or the list of actions of an event, as [`RenderedNode::event`] gives it.
    /// `event` is what the event carries: the text of an input, the row of a table.
    ///
    /// [`RenderedNode::event`]: crate::RenderedNode::event
    pub fn run(&mut self, action: &Value, event: Option<&Value>) -> Report {
        let mut run = Run {
            runtime: self,
            effects: Vec::new(),
        };
        let result = match action {
            Value::Array(actions) => run.sequence(actions, event, 1),
            action => run.action(action, event, 1),
        };
        Report {
            error: result.err(),
            effects: run.effects,
        }
    }

    /// Gives a request its answer: writes it to the state and runs the actions that follow.
    /// The answer of an older query is dropped when a newer one of the same source is on its way.
    pub fn settle(&mut self, pending: Pending, outcome: Result<Value, HostError>) -> Vec<Effect> {
        let (request, settling) = *pending.0;
        let mut run = Run {
            runtime: self,
            effects: Vec::new(),
        };
        match settling {
            Settling::Write { paths, follow } => {
                run.settle_write(
                    request.kind(),
                    Some(request.to_value()),
                    &paths,
                    &follow,
                    outcome,
                );
            }
            Settling::Query {
                source,
                run: number,
            } => run.settle_query(&source, number, outcome),
            Settling::Api { path, .. } => {
                if let (Some(path), Ok(data)) = (path, &outcome) {
                    run.write(Some(&path), Some(data.clone()));
                }
                run.respond(RequestKind::Api, Some(request.to_value()), outcome);
            }
        }
        run.effects
    }

    /// Gives up a request. That is no failure, so nothing is written and nothing follows.
    pub fn cancel(&mut self, pending: Pending) {
        if let Settling::Query { source, run } = pending.0 .1 {
            if let Some(runs) = self
                .sources
                .get_mut(&source)
                .filter(|runs| runs.latest == run)
            {
                runs.waiting.clear();
                runs.query = None;
            }
        }
    }

    /// Asks for the rows of every data source whose query is not the one it was last asked
    /// with. Call it when the document starts and after each change of the state. It asks for
    /// nothing when the host does not answer queries.
    pub fn load_sources(&mut self) -> Vec<Effect> {
        if !self.host.queries {
            return Vec::new();
        }
        let sources = self.document.sources();
        let names = sources.filter(|(_, source)| source.get("$query").is_some());
        let names: Vec<String> = names.map(|(name, _)| name.to_owned()).collect();
        let mut effects = Vec::new();
        for name in names {
            let last = self.sources.get(&name).and_then(|runs| runs.query.as_ref());
            if last.is_some() && last == self.query_of(&name).as_ref() {
                continue;
            }
            effects.push(match self.start_query(&name, None) {
                Ok(pending) => Effect::Request(pending),
                Err(error) => Effect::ActionFailed(error),
            });
        }
        effects
    }

    /// The query of a data source with its bindings to `state` and `session` resolved.
    fn query_of(&self, source: &str) -> Option<Value> {
        let query = self.document.query(source)?;
        resolve_query(query, self.state.value(), &self.session)
    }

    fn start_query(&mut self, source: &str, follow: Option<Follow>) -> Result<Pending, Error> {
        self.state
            .set(&format!("$data.{source}.status"), "loading".into())?;
        let query = self.query_of(source).unwrap_or_default();
        let runs = self.sources.entry(source.to_owned()).or_default();
        runs.latest += 1;
        runs.query = Some(query.clone());
        runs.waiting.extend(follow);
        let settling = Settling::Query {
            source: source.to_owned(),
            run: runs.latest,
        };
        let request = QueryRequest {
            source: source.to_owned(),
            query,
        };
        Ok(Pending::new(Request::Query(request), settling))
    }
}

/// `query` with every `{"$bind": "state.x"}` and `{"$bind": "session.x"}` in it resolved.
/// A data source belongs to the document and not to a node, so it reads no other scope.
fn resolve_query(query: &Value, state: &Value, session: &Value) -> Option<Value> {
    match query {
        Value::Object(fields) => {
            if let (1, Some(Value::String(path))) = (fields.len(), fields.get("$bind")) {
                let (scope, path) = path.split_once('.')?;
                let root = match scope {
                    "state" => state,
                    "session" => session,
                    _ => return None,
                };
                return get_by_path(root, path).cloned();
            }
            let resolve = |(key, value): (&String, &Value)| {
                Some((key.clone(), resolve_query(value, state, session)?))
            };
            Some(Value::Object(fields.iter().filter_map(resolve).collect()))
        }
        Value::Array(items) => {
            let resolve = |item| resolve_query(item, state, session).unwrap_or(Value::Null);
            Some(Value::Array(items.iter().map(resolve).collect()))
        }
        plain => Some(plain.clone()),
    }
}

/// One action on its way, and what the host has to do because of it.
struct Run<'r> {
    runtime: &'r mut Runtime,
    effects: Vec<Effect>,
}

impl Run<'_> {
    fn sequence(
        &mut self,
        actions: &[Value],
        event: Option<&Value>,
        depth: usize,
    ) -> Result<(), Error> {
        let mut actions = actions.iter();
        actions.try_for_each(|action| self.action(action, event, depth))
    }

    fn action(&mut self, action: &Value, event: Option<&Value>, depth: usize) -> Result<(), Error> {
        if depth > MAX_ACTION_DEPTH {
            let message = format!("The actions are nested deeper than {MAX_ACTION_DEPTH} levels.");
            return Err(Error::new(ErrorCode::Validation, message));
        }
        let Some((kind, config)) = kind_of(action) else {
            return Err(unknown_action(action));
        };
        if let ("sequence", Value::Array(actions)) = (kind, config) {
            return self.sequence(actions, event, depth + 1);
        }
        let Some(config) = config.as_object() else {
            return Err(malformed(kind, "holds the wrong kind of value"));
        };
        let text = |key: &str| {
            let text = config.get(key).and_then(Value::as_str).map(str::to_owned);
            text.ok_or_else(|| malformed(kind, &format!("needs a string as its \"{key}\"")))
        };

        match kind {
            "if" => {
                let condition = config.get("condition");
                let met = condition.is_some_and(|it| is_met(it, &self.runtime.scope()));
                let branch = config.get(if met { "then" } else { "else" });
                match branch.filter(|action| !action.is_null()) {
                    Some(action) => self.action(action, event, depth + 1),
                    None => Ok(()),
                }
            }
            "setState" => {
                let path = state_path(kind, config, "path")?.unwrap_or_default();
                let value = self.state_value(config.get("value"), event);
                self.runtime.state.write(&path, value)
            }
            "navigate" => {
                let route = self.marked_value(config.get("route"), event);
                if let Some(route @ (Value::String(_) | Value::Object(_))) = route {
                    self.effects.push(Effect::Navigate(route));
                }
                Ok(())
            }
            "showSnackbar" => {
                let message = text("message")?;
                let duration_ms = config.get("duration").and_then(Value::as_f64);
                self.effects.push(Effect::Snackbar {
                    message,
                    duration_ms: duration_ms.unwrap_or(3000.0),
                });
                Ok(())
            }
            "showDialog" => {
                let (title, content) = (text("title")?, text("content")?);
                self.effects.push(Effect::Dialog { title, content });
                Ok(())
            }
            "validate" => {
                let fields = config.get("fields").and_then(Value::as_array);
                let names = fields.into_iter().flatten().filter_map(Value::as_str);
                let fields = names.map(str::to_owned).collect();
                self.effects.push(Effect::Validate { fields });
                Ok(())
            }
            "api" => self.api(config),
            "query" => {
                self.query(config, event, depth);
                Ok(())
            }
            "mutate" | "command" | "download" => self.request(kind, config, event, depth),
            _ => Err(malformed(kind, "must hold a list of actions")),
        }
    }

    /// What a `setState` writes. `null` stands for what the event carries, when it carries
    /// something: `{"setState": {"path": "name", "value": null}}` on the change of an input.
    fn state_value(&self, value: Option<&Value>, event: Option<&Value>) -> Option<Value> {
        match (value, event) {
            (Some(Value::Null), Some(event)) => Some(event.clone()),
            (value, event) => self.marked_value(value, event),
        }
    }

    /// `value`, or what it gives when it is a `$bind` to the event or an `$expr`.
    fn marked_value(&self, value: Option<&Value>, event: Option<&Value>) -> Option<Value> {
        let value = value?;
        if let Some(path) = value.get("$bind") {
            return event_value(path, event).cloned();
        }
        if let Some(expr) = value.get("$expr") {
            let scope = self.runtime.scope();
            return evaluate(expr, &scope).map(std::borrow::Cow::into_owned);
        }
        Some(value.clone())
    }

    /// Writes to the state after the action was accepted. A path the state cannot hold is told
    /// to the host and does not undo what the host did.
    fn write(&mut self, path: Option<&str>, value: Option<Value>) {
        if let Some(Err(error)) = path.map(|path| self.runtime.state.write(path, value)) {
            self.effects.push(Effect::ActionFailed(error));
        }
    }

    fn respond(
        &mut self,
        kind: RequestKind,
        request: Option<Value>,
        outcome: Result<Value, HostError>,
    ) {
        let failure = outcome.as_ref().err().map(|error| error.message.clone());
        self.effects.push(Effect::Responded(Response {
            kind,
            request,
            outcome,
        }));
        if let Some(message) = failure {
            self.effects.push(Effect::Snackbar {
                message,
                duration_ms: FAILURE_DURATION,
            });
        }
    }

    /// Runs an action that follows an answer. Its failure is its own and changes no answer.
    fn follow(&mut self, action: Option<&Value>, event: &Value, depth: usize) {
        if let Some(Err(error)) = action.map(|action| self.action(action, Some(event), depth)) {
            self.effects.push(Effect::ActionFailed(error));
        }
    }

    /// Starts a `mutate`, a `command` or a `download`.
    fn request(
        &mut self,
        kind: &'static str,
        config: &Map<String, Value>,
        event: Option<&Value>,
        depth: usize,
    ) -> Result<(), Error> {
        let paths = Paths::read(kind, config)?;
        let follow = Follow::read(config, depth);
        let state = &mut self.runtime.state;
        if let Some(path) = &paths.status {
            state.set(path, "loading".into())?;
        }
        if let Some(path) = &paths.error {
            state.unset(path)?;
        }
        if let Some(path) = &paths.fields {
            state.set(path, json!({}))?;
        }

        let host = &self.runtime.host;
        let (request_kind, is_on) = match kind {
            "mutate" => (RequestKind::Mutate, host.mutations),
            "command" => (RequestKind::Command, host.commands),
            _ => (RequestKind::Download, host.downloads),
        };
        match build_request(kind, config, event, &self.runtime.scope()) {
            Ok(request) if is_on => {
                let follow = Box::new(follow);
                let pending = Pending::new(request, Settling::Write { paths, follow });
                self.effects.push(Effect::Request(pending));
            }
            Ok(request) => {
                let error = HostError::new(format!("\"{kind}\" actions are off in this host"));
                let request = Some(request.to_value());
                self.settle_write(request_kind, request, &paths, &follow, Err(error));
            }
            Err(message) => {
                let outcome = Err(HostError::new(message));
                self.settle_write(request_kind, None, &paths, &follow, outcome);
            }
        }
        Ok(())
    }

    fn settle_write(
        &mut self,
        kind: RequestKind,
        request: Option<Value>,
        paths: &Paths,
        follow: &Follow,
        outcome: Result<Value, HostError>,
    ) {
        let status = if outcome.is_ok() { "success" } else { "error" };
        let error = outcome.as_ref().err();
        if let (Some(path), Ok(data)) = (&paths.result, &outcome) {
            self.write(Some(path), Some(data.clone()));
        }
        self.write(paths.status.as_deref(), Some(status.into()));
        self.write(
            paths.error.as_deref(),
            error.map(|error| error.message.as_str().into()),
        );
        let fields = error.map_or_else(|| json!({}), HostError::fields_value);
        self.write(paths.fields.as_deref(), Some(fields));

        self.settle_follow(kind, request, follow, outcome);
    }

    /// Tells the host how a request ended and runs what follows.
    fn settle_follow(
        &mut self,
        kind: RequestKind,
        request: Option<Value>,
        follow: &Follow,
        outcome: Result<Value, HostError>,
    ) {
        let action = match &outcome {
            Ok(_) => follow.on_success.as_ref(),
            Err(_) => follow.on_error.as_ref(),
        };
        let response = Response {
            kind,
            request,
            outcome,
        };
        let event = action.map(|_| match &response.outcome {
            Ok(data) => data.clone(),
            Err(error) => response.failure(error),
        });
        self.respond(response.kind, response.request, response.outcome);
        if let Some(event) = event {
            self.follow(action, &event, follow.depth);
        }
    }

    fn query(&mut self, config: &Map<String, Value>, event: Option<&Value>, depth: usize) {
        let follow = Follow::read(config, depth);
        let target = config.get("target");
        let target = target.and_then(|it| resolve_value(it, event, &self.runtime.scope()));
        let target = target.unwrap_or_default();
        let message = match target.as_str() {
            None | Some("") => "\"query\" needs the name of a data source as its target".into(),
            Some(name) if self.runtime.document.query(name).is_none() => {
                format!("\"query\" target \"{name}\" is not a $query data source of the document")
            }
            Some(_) if !self.runtime.host.queries => {
                "\"query\" actions are off in this host".into()
            }
            Some(name) => match self.runtime.start_query(name, Some(follow)) {
                Ok(pending) => return self.effects.push(Effect::Request(pending)),
                Err(error) => return self.effects.push(Effect::ActionFailed(error)),
            },
        };
        let request = Some(json!({ "target": target }));
        let outcome = Err(HostError::new(message));
        self.settle_follow(RequestKind::Query, request, &follow, outcome);
    }

    fn settle_query(&mut self, source: &str, number: u64, outcome: Result<Value, HostError>) {
        let runs = self.runtime.sources.get_mut(source);
        let Some(runs) = runs.filter(|runs| runs.latest == number) else {
            return;
        };
        let waiting = std::mem::take(&mut runs.waiting);

        let outcome = outcome.and_then(|answer| match answer {
            Value::Object(mut fields) => match fields.shift_remove("rows") {
                Some(rows @ Value::Array(_)) => Ok((rows, fields.shift_remove("total"))),
                _ => Err(HostError::new(
                    "The answer of a query must hold a list of rows",
                )),
            },
            _ => Err(HostError::new("The answer of a query must be an object")),
        });
        let path = |field: &str| format!("$data.{source}.{field}");
        let result = match outcome {
            Ok((rows, total)) => {
                self.write(Some(&path("status")), Some("success".into()));
                self.write(Some(&path("rows")), Some(rows));
                self.write(Some(&path("total")), total);
                self.write(Some(&path("error")), Some(Value::Null));
                Ok(())
            }
            Err(error) => {
                let code = error.code.as_deref().unwrap_or("server");
                let told = json!({"code": code, "message": error.message});
                self.write(Some(&path("status")), Some("error".into()));
                self.write(Some(&path("error")), Some(told));
                Err(error)
            }
        };

        for follow in waiting {
            let request = Some(json!({ "target": source }));
            if let Err(error) = &result {
                let outcome = Err(error.clone());
                self.settle_follow(RequestKind::Query, request, &follow, outcome);
                continue;
            }
            self.respond(RequestKind::Query, request, Ok(Value::Null));
            if follow.on_success.is_some() {
                let rows = self.runtime.state.get(&path("rows")).cloned();
                let rows = rows.unwrap_or_default();
                self.follow(follow.on_success.as_ref(), &rows, follow.depth);
            }
        }
    }

    fn api(&mut self, config: &Map<String, Value>) -> Result<(), Error> {
        let path = state_path("api", config, "dataSource")?;
        let host = &self.runtime.host;
        // One reference is the runtime's own. Every other one is a call that waits.
        let calls = Arc::strong_count(&self.runtime.api_calls) - 1;
        let request = if calls < host.max_api_calls {
            build_api_request(config, host.api_origin.as_deref(), &host.api_hosts)
        } else {
            let limit = host.max_api_calls;
            Err(format!(
                "Too many \"api\" actions wait for an answer (limit: {limit})"
            ))
        };
        match request {
            Ok(request) => {
                let _call = Arc::clone(&self.runtime.api_calls);
                let settling = Settling::Api { path, _call };
                let pending = Pending::new(Request::Api(request), settling);
                self.effects.push(Effect::Request(pending));
            }
            Err(message) => self.respond(RequestKind::Api, None, Err(HostError::new(message))),
        }
        Ok(())
    }
}

fn unknown_action(action: &Value) -> Error {
    let found = match action {
        Value::Object(fields) => match (fields.get("type"), fields.keys().next()) {
            (Some(Value::String(name)), _) => format!("the type \"{name}\""),
            (_, Some(key)) => format!("the key \"{key}\""),
            _ => "an empty object".into(),
        },
        _ => "a value that is no object".into(),
    };
    let kinds = crate::action::ACTION_KINDS.join(", ");
    let message = format!("No action has {found}. An action holds one of: {kinds}.");
    Error::new(ErrorCode::UnknownAction, message)
}

fn malformed(kind: &str, what: &str) -> Error {
    Error::new(
        ErrorCode::Validation,
        format!("The action \"{kind}\" {what}."),
    )
}
