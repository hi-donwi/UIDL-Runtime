//! The parameters of a component (`docs/adr/0029-a-component-takes-parameters.md`).
//!
//! A definition declares them, an instance gives their arguments, and the content of the
//! definition reads them as `param.<name>`. Instead of copying a definition for each instance,
//! every node carries the arguments of the place where it was written. Only an action is copied,
//! because it runs after the arguments are gone.

use std::borrow::Cow;
use std::cell::Cell;
use std::collections::BTreeMap;
use std::sync::Arc;

use serde_json::{json, Map, Value};

use crate::expr::evaluate;
use crate::scope::{get_by_path, reserved_segment, Scope};

/// How many JSON values the actions of one pass may be copied to. An instance can give the
/// actions it was given twice, so a small document could make them very many.
pub(crate) const MAX_COPIED_VALUES: usize = 1_000_000;

/// How deep the JSON of actions may be nested once they are written into each other.
const MAX_COPIED_DEPTH: usize = 512;

/// The actions grew past [`MAX_COPIED_VALUES`] or [`MAX_COPIED_DEPTH`].
#[derive(Debug)]
pub(crate) struct TooLarge;

/// What an instance gave for a parameter.
#[derive(Debug)]
enum Argument<'a> {
    /// What the document wrote stands where the parameter is read, as if it had been written
    /// there. What was computed is data, and is never read as a binding or an action.
    Value {
        value: Cow<'a, Value>,
        is_written: bool,
    },
    /// The actions, and how many JSON values they are.
    Actions { actions: Vec<Value>, size: usize },
}

/// What the content of a definition reads for one instance of it.
#[derive(Debug, Default)]
pub(crate) struct Arguments<'a> {
    given: BTreeMap<&'a str, Argument<'a>>,
    /// What the variants change for these arguments, by the id of the node.
    patches: BTreeMap<&'a str, Vec<&'a Map<String, Value>>>,
}

/// The path below `param` of a value that is a reference to a parameter.
pub(crate) fn param_path(value: &Value) -> Option<&str> {
    value.get("$bind")?.as_str()?.strip_prefix("param.")
}

/// Whether a value is worked out when it is read, as a prop is: a `$bind` or an `$expr`.
fn is_resolvable(value: &Value) -> bool {
    value.get("$bind").is_some() || value.get("$expr").is_some()
}

impl<'a> Arguments<'a> {
    /// The arguments an instance gives to `definition`, or `None` when that declares no
    /// parameter. `written` gives the argument the instance writes under a name. `outer` holds
    /// the arguments of the definition the instance is written in, and `scope` is what a
    /// binding reads there, with `outer` in it. `left` is how much may be copied yet.
    pub(crate) fn of_instance(
        definition: &'a Map<String, Value>,
        written: impl Fn(&str) -> Option<&'a Value>,
        outer: Option<&Arc<Arguments<'a>>>,
        scope: &Scope<'a>,
        left: &mut usize,
    ) -> Result<Option<Arc<Self>>, TooLarge> {
        let Some(declared) = definition.get("params").and_then(Value::as_object) else {
            return Ok(None);
        };
        let mut arguments = Self::default();
        for (name, parameter) in declared {
            let given = written(name).filter(|value| !value.is_null());
            let default = parameter.get("default").filter(|value| !value.is_null());
            let is_action = parameter.get("type").is_some_and(|it| it == "action");
            let argument = if is_action {
                actions_of(given, default, outer, left)?
            } else {
                value_of(given, default, outer, scope)
            };
            if let Some(argument) = argument {
                arguments.given.insert(name, argument);
            }
        }
        arguments.choose(definition);
        Ok(Some(Arc::new(arguments)))
    }

    /// Finds what the variants of `definition` change for these arguments.
    fn choose(&mut self, definition: &'a Map<String, Value>) {
        let variants = definition.get("variants").and_then(Value::as_object);
        for (name, choices) in variants.into_iter().flatten() {
            let Some(Argument::Value { value, .. }) = self.given.get(name.as_str()) else {
                continue;
            };
            let choice = match value.as_ref() {
                Value::String(choice) => choices.get(choice),
                Value::Bool(choice) => choices.get(if *choice { "true" } else { "false" }),
                _ => None,
            };
            for (id, patch) in choice.and_then(Value::as_object).into_iter().flatten() {
                if let Some(patch) = patch.as_object() {
                    self.patches.entry(id).or_default().push(patch);
                }
            }
        }
    }

    /// The changes of the variants to the node with this id, the last one on top.
    pub(crate) fn patches(&self, id: &str) -> Vec<&'a Map<String, Value>> {
        self.patches.get(id).cloned().unwrap_or_default()
    }

    /// The value at `path`, such as `row.name`, or `None` for nothing and for actions.
    pub(crate) fn value(&self, path: &str) -> Option<Cow<'a, Value>> {
        self.read(path).map(|(value, _)| value)
    }

    /// The value at `path` when the document wrote it.
    pub(crate) fn written(&self, path: &str) -> Option<Cow<'a, Value>> {
        let (value, is_written) = self.read(path)?;
        is_written.then_some(value)
    }

    /// Whether the parameter `name` holds actions.
    pub(crate) fn has_actions(&self, name: &str) -> bool {
        matches!(self.given.get(name), Some(Argument::Actions { .. }))
    }

    /// The value at `path`, and whether it stands there as if the document had written it.
    fn read(&self, path: &str) -> Option<(Cow<'a, Value>, bool)> {
        if reserved_segment(path).is_some() {
            return None;
        }
        let (name, rest) = match path.split_once('.') {
            Some((name, rest)) => (name, Some(rest)),
            None => (path, None),
        };
        let Argument::Value { value, is_written } = self.given.get(name)? else {
            return None;
        };
        let value = match (rest, value) {
            (None, value) => value.clone(),
            (Some(rest), Cow::Borrowed(value)) => Cow::Borrowed(get_by_path(value, rest)?),
            (Some(rest), Cow::Owned(value)) => Cow::Owned(get_by_path(value, rest)?.clone()),
        };
        let is_written = *is_written && !is_resolvable(&value);
        (!value.is_null()).then_some((value, is_written))
    }
}

fn value_of<'a>(
    given: Option<&'a Value>,
    default: Option<&'a Value>,
    outer: Option<&Arc<Arguments<'a>>>,
    scope: &Scope<'a>,
) -> Option<Argument<'a>> {
    let argument = given.and_then(|given| {
        if let (Some(outer), Some(path)) = (outer, param_path(given)) {
            return outer.read(path);
        }
        let value = if let Some(path) = given.get("$bind") {
            scope.resolve(path.as_str()?)
        } else if let Some(expr) = given.get("$expr") {
            evaluate(expr, scope)
        } else {
            return Some((Cow::Borrowed(given), true));
        };
        Some((value.filter(|value| !value.is_null())?, false))
    });
    let argument = argument.or_else(|| Some((Cow::Borrowed(default?), true)));
    argument.map(|(value, is_written)| Argument::Value { value, is_written })
}

/// The document writes the actions of a component. A value from the state never becomes one.
fn actions_of<'a>(
    given: Option<&'a Value>,
    default: Option<&'a Value>,
    outer: Option<&Arc<Arguments<'a>>>,
    left: &mut usize,
) -> Result<Option<Argument<'a>>, TooLarge> {
    let list = |actions: &Value| match actions {
        Value::Array(actions) => actions.clone(),
        action => vec![action.clone()],
    };
    let can_be_actions =
        |value: &Value| (value.is_object() || value.is_array()) && !is_resolvable(value);

    let actions = match (given, outer) {
        (Some(given), Some(outer)) => match param_path(given) {
            Some(path) if outer.has_actions(path) => {
                Some(Binder::new(outer, *left).actions(std::slice::from_ref(given))?)
            }
            Some(path) => match outer.read(path) {
                Some((value, true)) if can_be_actions(&value) => Some(list(&value)),
                Some(_) => return Ok(None),
                None => None,
            },
            None if can_be_actions(given) => {
                Some(Binder::new(outer, *left).actions(match given {
                    Value::Array(actions) => actions,
                    action => std::slice::from_ref(action),
                })?)
            }
            None => None,
        },
        (Some(given), None) if can_be_actions(given) => Some(list(given)),
        (Some(_), None) => return Ok(None),
        (None, _) => None,
    };
    let actions = actions.or_else(|| default.filter(|it| can_be_actions(it)).map(list));
    let Some(actions) = actions else {
        return Ok(None);
    };
    let size = charge(&actions, left)?;
    Ok(Some(Argument::Actions { actions, size }))
}

/// Takes the size of `values`, which were copied, from what is `left`, and gives it.
fn charge(values: &[Value], left: &mut usize) -> Result<usize, TooLarge> {
    fn weigh(values: &[Value], depth: usize) -> Result<usize, TooLarge> {
        values.iter().try_fold(0, |sum, value| {
            if depth > MAX_COPIED_DEPTH {
                return Err(TooLarge);
            }
            let inside = match value {
                Value::Array(items) => weigh(items, depth + 1)?,
                Value::Object(fields) => fields.values().try_fold(0, |sum, field| {
                    Ok(sum + weigh(std::slice::from_ref(field), depth + 1)?)
                })?,
                _ => 0,
            };
            Ok(sum + 1 + inside)
        })
    }
    let size = weigh(values, 1)?;
    *left = left.checked_sub(size).ok_or(TooLarge)?;
    Ok(size)
}

/// The actions of an event with every parameter replaced by its argument, or `None` when they
/// are a parameter that holds none.
pub(crate) fn event_actions<'a>(
    actions: &'a Value,
    arguments: Option<&Arc<Arguments<'a>>>,
    left: &mut usize,
) -> Result<Option<Cow<'a, Value>>, TooLarge> {
    let Some(arguments) = arguments.filter(|_| reads_param(actions)) else {
        return Ok(Some(Cow::Borrowed(actions)));
    };
    let binder = Binder::new(arguments, *left);
    let bound = match actions {
        Value::Array(list) => Value::Array(binder.actions(list)?),
        reference if param_path(reference).is_some() => {
            if param_path(reference).is_none_or(|name| !arguments.has_actions(name)) {
                return Ok(None);
            }
            Value::Array(binder.actions(std::slice::from_ref(reference))?)
        }
        action => binder.action(action)?,
    };
    charge(std::slice::from_ref(&bound), left)?;
    Ok(Some(Cow::Owned(bound)))
}

/// Whether a text inside `value` can name a parameter.
fn reads_param(value: &Value) -> bool {
    match value {
        Value::String(text) => text.starts_with("param."),
        Value::Array(items) => items.iter().any(reads_param),
        Value::Object(fields) => fields.values().any(reads_param),
        _ => false,
    }
}

/// Whether an action hands this field on as it is, where data can only be sent or shown.
fn is_plain_field(kind: &str, key: &str) -> bool {
    matches!(
        (kind, key),
        ("api", "body")
            | ("showSnackbar", "message" | "duration")
            | ("showDialog", "title" | "content")
    )
}

/// Writes the arguments of one instance into actions. The number of values of an argument is
/// known before it is copied, so what does not fit is never made.
struct Binder<'b, 'a> {
    arguments: &'b Arc<Arguments<'a>>,
    left: Cell<usize>,
}

impl<'b, 'a> Binder<'b, 'a> {
    fn new(arguments: &'b Arc<Arguments<'a>>, left: usize) -> Self {
        let left = Cell::new(left);
        Self { arguments, left }
    }

    /// The actions of the parameter `name`. There are none in one that holds a value.
    fn actions_at(&self, name: &str) -> Result<&'b [Value], TooLarge> {
        let Some(Argument::Actions { actions, size }) = self.arguments.given.get(name) else {
            return Ok(&[]);
        };
        let left = self.left.get().checked_sub(*size).ok_or(TooLarge)?;
        self.left.set(left);
        Ok(actions)
    }

    /// A list of actions, in which a parameter that holds actions stands for all of them.
    fn actions(&self, list: &[Value]) -> Result<Vec<Value>, TooLarge> {
        let mut bound = Vec::with_capacity(list.len());
        for item in list {
            match param_path(item) {
                Some(name) => bound.extend_from_slice(self.actions_at(name)?),
                None => bound.push(self.action(item)?),
            }
        }
        Ok(bound)
    }

    fn action(&self, action: &Value) -> Result<Value, TooLarge> {
        if let Some(name) = param_path(action) {
            return Ok(json!({ "sequence": self.actions_at(name)? }));
        }
        let Value::Object(kinds) = action else {
            return Ok(action.clone());
        };
        let mut bound = Map::new();
        for (kind, config) in kinds {
            let config = match config {
                Value::Array(list) if kind == "sequence" => Value::Array(self.actions(list)?),
                Value::Object(fields) => {
                    let mut config = Map::new();
                    for (key, value) in fields {
                        if let Some(value) = self.field(kind, key, value)? {
                            config.insert(key.clone(), value);
                        }
                    }
                    Value::Object(config)
                }
                other => other.clone(),
            };
            bound.insert(kind.clone(), config);
        }
        Ok(Value::Object(bound))
    }

    /// A field of an action. One that gets nothing is as if it was not written, but `setState`
    /// always writes a value.
    fn field(&self, kind: &str, key: &str, value: &Value) -> Result<Option<Value>, TooLarge> {
        if matches!(key, "then" | "else" | "onSuccess" | "onError") {
            return self.action(value).map(Some);
        }
        if kind == "if" && key == "condition" {
            return Ok(Some(self.expression(value)));
        }
        Ok(match param_path(value) {
            Some(path) if is_plain_field(kind, key) => {
                self.arguments.value(path).map(Cow::into_owned)
            }
            Some(path) => {
                let is_state_value = kind == "setState" && key == "value";
                self.given(path).or_else(|| is_state_value.then(nothing))
            }
            None if matches!(kind, "mutate" | "command" | "download") || is_resolvable(value) => {
                Some(self.value(value))
            }
            None => Some(value.clone()),
        })
    }

    /// What a reference to a parameter gives where an action works out a value.
    fn given(&self, path: &str) -> Option<Value> {
        let (value, is_written) = self.arguments.read(path)?;
        let value = value.into_owned();
        Some(if is_written {
            value
        } else {
            json!({ "$expr": { "literal": value } })
        })
    }

    /// A value of an action, however deep a parameter is inside it.
    fn value(&self, value: &Value) -> Value {
        match value {
            Value::Array(items) => items.iter().map(|item| self.value(item)).collect(),
            Value::Object(fields) => match param_path(value) {
                Some(path) => self.given(path).unwrap_or_else(nothing),
                None => fields
                    .iter()
                    .map(|(key, value)| {
                        let is_expression = key == "$expr";
                        let value = if is_expression {
                            self.expression(value)
                        } else {
                            self.value(value)
                        };
                        (key.clone(), value)
                    })
                    .collect(),
            },
            plain => plain.clone(),
        }
    }

    /// An expression in which every read of a parameter is the value it gives.
    fn expression(&self, expr: &Value) -> Value {
        let fields = match expr {
            Value::Array(operands) => {
                return operands.iter().map(|it| self.expression(it)).collect();
            }
            Value::Object(fields) if !fields.contains_key("literal") => fields,
            other => return other.clone(),
        };
        let path = fields.get("$bind").or_else(|| fields.get("path"));
        if let Some(path) = path.and_then(Value::as_str) {
            if let Some(path) = path.strip_prefix("param.") {
                let value = self.arguments.value(path).map(Cow::into_owned);
                return json!({ "literal": value });
            }
        }
        let over = fields.get("over").and_then(Value::as_str);
        if fields.contains_key("agg") && over.is_some_and(|path| path.starts_with("param.")) {
            let scope = Scope::new().with_arguments(self.arguments.clone());
            return json!({ "literal": evaluate(expr, &scope) });
        }
        fields
            .iter()
            .map(|(key, operand)| (key.clone(), self.expression(operand)))
            .collect()
    }
}

/// An expression that gives nothing.
fn nothing() -> Value {
    json!({ "$expr": { "literal": null } })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn arguments() -> Arc<Arguments<'static>> {
        let value = |text: &str, is_written| Argument::Value {
            value: Cow::Owned(text.into()),
            is_written,
        };
        Arc::new(Arguments {
            given: BTreeMap::from([
                ("written", value("w", true)),
                ("computed", value("c", false)),
            ]),
            patches: BTreeMap::new(),
        })
    }

    fn bound(action: Value) -> Value {
        let arguments = arguments();
        let binder = Binder::new(&arguments, MAX_COPIED_VALUES);
        binder.action(&action).expect("it is small")
    }

    #[test]
    fn writes_a_parameter_wherever_the_action_works_out_a_value() {
        let [written, computed, nothing] = ["written", "computed", "nothing"]
            .map(|name| json!({ "$bind": format!("param.{name}") }));
        let data = json!({"$expr": {"literal": "c"}});
        for (action, expected) in [
            (
                json!({"mutate": {"operation": "create", "collection": written, "id": nothing,
                                  "payload": {"a": written, "b": [computed], "c": {"d": nothing}}}}),
                json!({"mutate": {"operation": "create", "collection": "w",
                                  "payload": {"a": "w", "b": [data],
                                              "c": {"d": {"$expr": {"literal": null}}}}}}),
            ),
            (
                json!({"navigate": {"route": computed}}),
                json!({"navigate": {"route": data}}),
            ),
            // Data is handed on as it is where it is only sent or shown.
            (
                json!({"showSnackbar": {"message": computed}}),
                json!({"showSnackbar": {"message": "c"}}),
            ),
            (
                json!({"showDialog": {"title": written, "content": computed}}),
                json!({"showDialog": {"title": "w", "content": "c"}}),
            ),
            // It is not taken for what only the document writes.
            (
                json!({"api": {"url": computed, "method": "GET", "body": computed, "dataSource": computed}}),
                json!({"api": {"url": data, "method": "GET", "body": "c", "dataSource": data}}),
            ),
            // No binding is read inside the value of a `setState`.
            (
                json!({"setState": {"path": "x", "value": {"a": written}}}),
                json!({"setState": {"path": "x", "value": {"a": written}}}),
            ),
        ] {
            assert_eq!(bound(action), expected);
        }
    }
}
