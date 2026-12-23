use serde_json::{Map, Value};

use crate::error::{Error, ErrorCode};
use crate::scope::{get_by_path, list_position, reserved_segment};

/// The model of one document. A write changes only the values along its path.
#[derive(Debug, Clone)]
pub struct State {
    value: Value,
}

impl State {
    /// A state that starts as `initial`. Anything but an object starts empty.
    pub fn new(initial: Value) -> Self {
        let value = if initial.is_object() {
            initial
        } else {
            Value::Object(Map::new())
        };
        Self { value }
    }

    /// The whole state, always an object.
    pub fn value(&self) -> &Value {
        &self.value
    }

    /// The value at `path`, such as `user.name`.
    pub fn get(&self, path: &str) -> Option<&Value> {
        get_by_path(&self.value, path)
    }

    /// Writes `value` at `path`. An object missing along the path is made, and a plain value in
    /// the way is replaced by one. A list takes a write at the position of one of its items or
    /// right after the last.
    ///
    /// # Errors
    ///
    /// `INVALID_STATE` for a path that names nothing the state can hold. Nothing is written then.
    pub fn set(&mut self, path: &str, value: Value) -> Result<(), Error> {
        self.write(path, Some(value))
    }

    /// Removes the value at `path`. An item of a list becomes `null`, so the others stay in place.
    ///
    /// # Errors
    ///
    /// As [`State::set`].
    pub fn unset(&mut self, path: &str) -> Result<(), Error> {
        self.write(path, None)
    }

    pub(crate) fn write(&mut self, path: &str, value: Option<Value>) -> Result<(), Error> {
        if path.is_empty() {
            return Err(Error::new(
                ErrorCode::InvalidState,
                "A state path must not be empty.",
            ));
        }
        if let Some(segment) = reserved_segment(path) {
            return Err(Error::new(
                ErrorCode::InvalidState,
                format!(
                    "State path \"{path}\" is refused: \"{segment}\" is not a key of the model."
                ),
            ));
        }

        // Only a list refuses a key. A container made on the way is an object, so a refusal
        // always comes before the first change.
        let (parents, key) = path.rsplit_once('.').unwrap_or(("", path));
        let mut container = &mut self.value;
        if path.contains('.') {
            for segment in parents.split('.') {
                container = open(container, segment, path)?;
            }
        }
        if let Some(value) = value {
            *open(container, key, path)? = value;
        } else if let Value::Object(entries) = container {
            entries.shift_remove(key);
        } else {
            *open(container, key, path)? = Value::Null;
        }
        Ok(())
    }
}

/// The place `key` names in `container`, made when it is not there yet.
fn open<'a>(container: &'a mut Value, key: &str, path: &str) -> Result<&'a mut Value, Error> {
    if let Value::Array(items) = container {
        let position = list_position(key).filter(|position| *position <= items.len());
        let Some(position) = position else {
            return Err(Error::new(
                ErrorCode::InvalidState,
                format!(
                    "State path \"{path}\" is refused: a list of {} items has no place \"{key}\".",
                    items.len()
                ),
            ));
        };
        if position == items.len() {
            items.push(Value::Null);
        }
        return Ok(&mut items[position]);
    }
    if !container.is_object() {
        *container = Value::Object(Map::new());
    }
    match container {
        Value::Object(entries) => Ok(entries.entry(key).or_insert(Value::Null)),
        _ => unreachable!("the container was just made an object"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn writes_along_a_path() {
        let mut state = State::new(json!({"a": 1, "list": [{"x": 1}]}));
        state.set("b.c.d", json!(2)).unwrap();
        state.set("a.x", json!(3)).unwrap();
        state.set("list.0.x", json!(4)).unwrap();
        state.set("list.1.y", json!(5)).unwrap();
        assert_eq!(
            state.value(),
            &json!({"a": {"x": 3}, "list": [{"x": 4}, {"y": 5}], "b": {"c": {"d": 2}}})
        );
        state.unset("a").unwrap();
        state.unset("list.0").unwrap();
        state.unset("b.none").unwrap();
        assert_eq!(
            state.value(),
            &json!({"list": [null, {"y": 5}], "b": {"c": {"d": 2}}})
        );
    }

    #[test]
    fn refuses_a_path_the_state_cannot_hold_and_changes_nothing() {
        let before = json!({"list": [1, [2]]});
        let mut state = State::new(before.clone());
        for path in [
            "",
            "__proto__.x",
            "list.constructor",
            "list.name",
            "list.3",
            "list.4294967295",
            "list.1.9.x",
        ] {
            let error = state.set(path, json!(0)).unwrap_err();
            assert_eq!(error.code, ErrorCode::InvalidState, "{path}");
            assert_eq!(state.value(), &before, "{path}");
        }
    }
}
