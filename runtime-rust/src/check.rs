//! Checking the shape of JSON that came from outside, and naming the place of what is wrong.

use std::fmt::Write as _;

use serde_json::{Map, Value};

/// Something in a document or an action that does not have the shape it should.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Problem {
    /// Where it is, such as `root.children[0].id`. Empty for the value itself.
    pub path: String,
    /// What is wrong, for a person.
    pub message: String,
}

/// No more problems than this are listed, so the answer stays small for a large wrong document.
pub(crate) const MAX_PROBLEMS: usize = 100;

/// A place in the checked value. The path is only written out for a problem.
#[derive(Clone, Copy)]
pub(crate) struct At<'p> {
    parent: Option<&'p At<'p>>,
    step: Step<'p>,
}

#[derive(Clone, Copy)]
enum Step<'p> {
    Start,
    Key(&'p str),
    Index(usize),
}

impl<'p> At<'p> {
    pub(crate) const START: At<'static> = At {
        parent: None,
        step: Step::Start,
    };

    pub(crate) fn key(&'p self, key: &'p str) -> At<'p> {
        At {
            parent: Some(self),
            step: Step::Key(key),
        }
    }

    pub(crate) fn index(&'p self, index: usize) -> At<'p> {
        At {
            parent: Some(self),
            step: Step::Index(index),
        }
    }

    fn path(&self) -> String {
        let mut steps = Vec::new();
        let mut at = Some(self);
        while let Some(place) = at {
            steps.push(place.step);
            at = place.parent;
        }
        let mut path = String::new();
        for step in steps.into_iter().rev() {
            match step {
                Step::Start => {}
                Step::Key(key) if path.is_empty() => path.push_str(key),
                Step::Key(key) => {
                    path.push('.');
                    path.push_str(key);
                }
                Step::Index(index) => {
                    let _ = write!(path, "[{index}]");
                }
            }
        }
        path
    }
}

/// The JSON type a field must have.
#[derive(Clone, Copy)]
pub(crate) enum Kind {
    Text,
    Number,
    Flag,
    Object,
    List,
}

impl Kind {
    pub(crate) fn holds(self, value: &Value) -> bool {
        match self {
            Self::Text => value.is_string(),
            Self::Number => value.is_number(),
            Self::Flag => value.is_boolean(),
            Self::Object => value.is_object(),
            Self::List => value.is_array(),
        }
    }

    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::Text => "a string",
            Self::Number => "a number",
            Self::Flag => "true or false",
            Self::Object => "an object",
            Self::List => "a list",
        }
    }
}

/// Collects the problems of one value.
#[derive(Default)]
pub(crate) struct Checker {
    problems: Vec<Problem>,
}

impl Checker {
    pub(crate) fn into_problems(self) -> Vec<Problem> {
        self.problems
    }

    /// Whether checking further would list nothing more.
    pub(crate) fn is_full(&self) -> bool {
        self.problems.len() >= MAX_PROBLEMS
    }

    pub(crate) fn report(&mut self, at: &At<'_>, message: impl Into<String>) {
        if !self.is_full() {
            self.problems.push(Problem {
                path: at.path(),
                message: message.into(),
            });
        }
    }

    /// `value` as an object, or a problem.
    pub(crate) fn object<'a>(
        &mut self,
        value: &'a Value,
        at: &At<'_>,
    ) -> Option<&'a Map<String, Value>> {
        let object = value.as_object();
        if object.is_none() {
            self.report(at, "This must be an object.");
        }
        object
    }

    /// The field `key`, which must be there and be of `kind`.
    pub(crate) fn required<'a>(
        &mut self,
        fields: &'a Map<String, Value>,
        key: &str,
        kind: Kind,
        at: &At<'_>,
    ) -> Option<&'a Value> {
        if !fields.contains_key(key) {
            self.report(
                &at.key(key),
                format!("This is missing. It must be {}.", kind.name()),
            );
            return None;
        }
        self.optional(fields, key, kind, at)
    }

    /// The field `key`, which may be left out and must be of `kind` otherwise.
    pub(crate) fn optional<'a>(
        &mut self,
        fields: &'a Map<String, Value>,
        key: &str,
        kind: Kind,
        at: &At<'_>,
    ) -> Option<&'a Value> {
        let value = fields.get(key)?;
        if kind.holds(value) {
            return Some(value);
        }
        self.report(&at.key(key), format!("This must be {}.", kind.name()));
        None
    }

    /// The field `key`, which may be left out and must be one of `choices` otherwise.
    pub(crate) fn choice(
        &mut self,
        fields: &Map<String, Value>,
        key: &str,
        choices: &[&str],
        at: &At<'_>,
    ) {
        if let Some(value) = fields.get(key) {
            self.one_of(value, choices, &at.key(key));
        }
    }

    /// No other field than the `known` ones.
    pub(crate) fn only(&mut self, fields: &Map<String, Value>, known: &[&str], at: &At<'_>) {
        for key in fields.keys().filter(|key| !known.contains(&key.as_str())) {
            self.report(&at.key(key), "This field is not known here.");
        }
    }

    pub(crate) fn one_of(&mut self, value: &Value, choices: &[&str], at: &At<'_>) {
        if !value.as_str().is_some_and(|text| choices.contains(&text)) {
            self.report(at, format!("This must be one of: {}.", choices.join(", ")));
        }
    }
}
