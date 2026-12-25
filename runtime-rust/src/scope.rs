use std::borrow::Cow;
use std::collections::BTreeMap;
use std::sync::Arc;

use serde_json::Value;

use crate::params::Arguments;

/// The first segment of `path` that names a member of a host language's object model instead
/// of a key of the document's model (`spec/semantics/bindings.md`). No path resolves one.
pub fn reserved_segment(path: &str) -> Option<&str> {
    path.split('.')
        .find(|segment| matches!(*segment, "__proto__" | "constructor" | "prototype"))
}

/// The value at the dotted `path` below `value`. A missing key, a value that holds no keys and
/// a reserved segment all give `None`. A list is read by position, as in `items.0`.
pub fn get_by_path<'a>(value: &'a Value, path: &str) -> Option<&'a Value> {
    if reserved_segment(path).is_some() {
        return None;
    }
    path.split('.').try_fold(value, child)
}

/// The value `key` names directly below `value`.
pub(crate) fn child<'a>(value: &'a Value, key: &str) -> Option<&'a Value> {
    match value {
        Value::Object(entries) => entries.get(key),
        Value::Array(items) => items.get(list_position(key)?),
        _ => None,
    }
}

/// The position `key` names in a list: `0`, or digits that do not start with one.
pub(crate) fn list_position(key: &str) -> Option<usize> {
    let digits = !key.is_empty() && key.bytes().all(|byte| byte.is_ascii_digit());
    (digits && (key == "0" || !key.starts_with('0')))
        .then(|| key.parse().ok())
        .flatten()
}

/// What a binding can read: the five render scopes of `spec/semantics/state.md`.
///
/// A scope borrows what it shows, so making one copies no data.
#[derive(Debug, Clone, Default)]
pub struct Scope<'a> {
    state: Option<&'a Value>,
    session: Option<&'a Value>,
    route: Option<&'a Value>,
    data: Option<&'a Value>,
    local: Option<&'a Value>,
    sources: Option<Arc<BTreeMap<&'a str, &'a Value>>>,
    item: Option<Arc<Item<'a>>>,
    /// What `param` reads in the content of a definition. It is no scope of its own.
    arguments: Option<Arc<Arguments<'a>>>,
}

/// One item of a repeated node, and the items of the repeated nodes around it.
#[derive(Debug)]
struct Item<'a> {
    name: &'a str,
    value: &'a Value,
    index: usize,
    outer: Option<Arc<Item<'a>>>,
}

impl<'a> Scope<'a> {
    /// A scope that shows nothing yet.
    pub fn new() -> Self {
        Self::default()
    }

    /// Reads the scopes from one object: `{"state": {...}, "session": {...}, ...}`.
    pub fn from_value(scopes: &'a Value) -> Self {
        Self {
            state: scopes.get("state"),
            session: scopes.get("session"),
            route: scopes.get("route"),
            data: scopes.get("data"),
            local: scopes.get("local"),
            sources: None,
            item: None,
            arguments: None,
        }
    }

    /// The same scope with `state` as its `state`.
    pub fn with_state(mut self, state: &'a Value) -> Self {
        self.state = Some(state);
        self
    }

    /// The same scope with `session` as its `session`.
    pub fn with_session(mut self, session: &'a Value) -> Self {
        self.session = Some(session);
        self
    }

    /// The same scope with `route` as its `route`.
    pub fn with_route(mut self, route: &'a Value) -> Self {
        self.route = Some(route);
        self
    }

    /// The same scope with `data` as its `data`.
    pub fn with_data(mut self, data: &'a Value) -> Self {
        self.data = Some(data);
        self
    }

    /// The same scope with `local` as its `local`.
    pub fn with_local(mut self, local: &'a Value) -> Self {
        self.local = Some(local);
        self
    }

    /// The same scope with the rows of each data source as its `data`.
    pub(crate) fn with_sources(mut self, sources: BTreeMap<&'a str, &'a Value>) -> Self {
        self.sources = Some(Arc::new(sources));
        self
    }

    /// The scope of one item of a repeated node: the item under `name`, and its `index`.
    pub(crate) fn with_item(&self, name: &'a str, value: &'a Value, index: usize) -> Self {
        let outer = self.item.clone();
        Self {
            item: Some(Arc::new(Item {
                name,
                value,
                index,
                outer,
            })),
            ..self.clone()
        }
    }

    /// The same scope inside a definition, where `param` reads `arguments`.
    pub(crate) fn with_arguments(mut self, arguments: Arc<Arguments<'a>>) -> Self {
        self.arguments = Some(arguments);
        self
    }

    /// The rows of the data source `name`.
    pub(crate) fn source(&self, name: &str) -> Option<&'a Value> {
        match &self.sources {
            Some(sources) => sources.get(name).copied(),
            None => child(self.data?, name),
        }
    }

    /// The value the binding `path` names, such as `state.user.name`. An unknown scope and a
    /// missing key give `None`.
    pub fn resolve(&self, path: &str) -> Option<Cow<'a, Value>> {
        let (scope, rest) = path.split_once('.')?;
        if reserved_segment(rest).is_some() {
            return None;
        }
        let root = match scope {
            "state" => self.state,
            "session" => self.session,
            "route" => self.route,
            "data" => return self.resolve_data(rest).map(Cow::Borrowed),
            "local" => return self.resolve_local(rest),
            "param" => {
                let value = self.arguments.as_ref()?.value(rest);
                return Some(value.unwrap_or(Cow::Owned(Value::Null)));
            }
            _ => None,
        };
        get_by_path(root?, rest).map(Cow::Borrowed)
    }

    fn resolve_data(&self, path: &str) -> Option<&'a Value> {
        let (name, rest) = split_first(path);
        below(self.source(name)?, rest)
    }

    fn resolve_local(&self, path: &str) -> Option<Cow<'a, Value>> {
        let (name, rest) = split_first(path);
        let mut item = self.item.as_deref();
        while let Some(found) = item {
            if name == "index" {
                return rest.is_none().then(|| Cow::Owned(Value::from(found.index)));
            }
            if name == found.name {
                return below(found.value, rest).map(Cow::Borrowed);
            }
            item = found.outer.as_deref();
        }
        get_by_path(self.local?, path).map(Cow::Borrowed)
    }
}

fn split_first(path: &str) -> (&str, Option<&str>) {
    match path.split_once('.') {
        Some((first, rest)) => (first, Some(rest)),
        None => (path, None),
    }
}

fn below<'a>(value: &'a Value, path: Option<&str>) -> Option<&'a Value> {
    match path {
        Some(path) => get_by_path(value, path),
        None => Some(value),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_objects_by_key_and_lists_by_position() {
        let model = json!({"a": {"b": [10, {"c": null}]}, "": {"": 1}});
        assert_eq!(get_by_path(&model, "a.b.0"), Some(&json!(10)));
        assert_eq!(get_by_path(&model, "a.b.1.c"), Some(&Value::Null));
        assert_eq!(get_by_path(&model, "."), Some(&json!(1)));
        for missing in [
            "a.x",
            "a.b.2",
            "a.b.00",
            "a.b.+1",
            "a.b.length",
            "a.b.0.x",
            "x",
        ] {
            assert_eq!(get_by_path(&model, missing), None, "{missing}");
        }
    }

    #[test]
    fn never_resolves_a_reserved_segment() {
        let scopes = json!({"state": {"constructor": {"name": 1}, "a": {"__proto__": 2}}});
        let scope = Scope::from_value(&scopes);
        assert!(scope.resolve("state.constructor.name").is_none());
        assert!(scope.resolve("state.a.__proto__").is_none());
    }

    #[test]
    fn an_inner_item_hides_the_outer_one_of_the_same_name() {
        let rows = json!([{"id": 1}, {"id": 2}]);
        let outer = Scope::new().with_item("row", &rows[0], 0);
        let inner = outer.with_item("cell", &rows[1], 1);
        assert_eq!(*inner.resolve("local.row.id").unwrap(), json!(1));
        assert_eq!(*inner.resolve("local.cell.id").unwrap(), json!(2));
        assert_eq!(*inner.resolve("local.index").unwrap(), json!(1));
        let same = outer.with_item("row", &rows[1], 1);
        assert_eq!(*same.resolve("local.row.id").unwrap(), json!(2));
        assert!(same.resolve("local.index.x").is_none());
        assert!(same.resolve("local").is_none());
    }
}
