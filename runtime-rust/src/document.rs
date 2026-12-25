use serde_json::{Map, Value};

use crate::check::{At, Checker, Kind, Problem};
use crate::error::{Error, ErrorCode};
use crate::params::param_path;
use crate::scope::reserved_segment;

/// The version of the UIDL specification this runtime reads (`spec/versioning.md`).
pub const SPEC_VERSION: &str = "1.0";

/// How deep the nodes of a document may be nested.
pub const MAX_NODE_DEPTH: usize = 256;

/// Checks the `version` of a document: `major.minor`, of the major version this runtime reads.
/// A third part, as in `1.0.0`, is allowed and not read.
///
/// # Errors
///
/// `MALFORMED_VERSION` for anything else than a version, `UNSUPPORTED_VERSION` for a version of
/// another major.
pub fn check_version(version: &Value) -> Result<(), Error> {
    let malformed = || {
        Error::new(
            ErrorCode::MalformedVersion,
            format!("The version of the document must be major.minor, such as \"{SPEC_VERSION}\"."),
        )
    };
    let version = version.as_str().ok_or_else(malformed)?;
    let parts: Vec<&str> = version.split('.').collect();
    let is_number =
        |part: &&str| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit());
    if !(2..=3).contains(&parts.len()) || !parts.iter().all(is_number) {
        return Err(malformed());
    }

    let supported = SPEC_VERSION.split('.').next();
    if Some(parts[0].trim_start_matches('0')) == supported {
        return Ok(());
    }
    Err(Error::new(
        ErrorCode::UnsupportedVersion,
        format!(
            "This runtime reads UIDL {SPEC_VERSION}, and the document is of version {version}."
        ),
    ))
}

/// Finds what in `document` does not have the shape of a UIDL document. It lists the first 100
/// problems. An empty list means the shape is right; the version is checked by
/// [`check_version`].
pub fn validate_document(document: &Value) -> Vec<Problem> {
    let mut checker = Checker::default();
    check_document(document, &mut checker);
    checker.into_problems()
}

fn check_document(document: &Value, checker: &mut Checker) {
    let at = &At::START;
    let Some(fields) = checker.object(document, at) else {
        return;
    };
    for key in ["version", "id", "name"] {
        checker.required(fields, key, Kind::Text, at);
    }
    for key in ["$schema", "route", "theme"] {
        checker.optional(fields, key, Kind::Text, at);
    }
    for key in ["state", "dataSources"] {
        checker.optional(fields, key, Kind::Object, at);
    }

    let place = at.key("presentationPreset");
    if let Some(preset) = checker.optional(fields, "presentationPreset", Kind::Object, at) {
        let preset = preset.as_object().into_iter().flatten();
        let mut seen = 0;
        for (key, value) in preset {
            if !matches!(key.as_str(), "id" | "version") {
                checker.report(&place.key(key), "A preset holds only an id and a version.");
            } else if value.as_str().is_some_and(|text| !text.is_empty()) {
                seen += 1;
            } else {
                checker.report(&place.key(key), "This must be a string that is not empty.");
                seen += 1;
            }
        }
        if seen < 2 {
            checker.report(&place, "A preset needs an id and a version.");
        }
    }

    let place = at.key("layout");
    if let Some(Value::Object(layout)) = checker.optional(fields, "layout", Kind::Object, at) {
        let containers = ["full", "constrained", "narrow", "prose"];
        checker.choice(layout, "container", &containers, &place);
        checker.optional(layout, "maxWidth", Kind::Text, &place);
        checker.optional(layout, "padding", Kind::Text, &place);
        checker.optional(layout, "centered", Kind::Flag, &place);
    }

    let place = at.key("definitions");
    if let Some(Value::Object(definitions)) =
        checker.optional(fields, "definitions", Kind::Object, at)
    {
        for (name, node) in definitions {
            check_node(node, &place.key(name), 1, checker);
            check_component(node, &place.key(name), checker);
        }
    }
    match fields.get("root") {
        Some(root) => check_node(root, &at.key("root"), 1, checker),
        None => checker.report(&at.key("root"), "This is missing. It must be a node."),
    }
}

fn check_node(node: &Value, at: &At<'_>, depth: usize, checker: &mut Checker) {
    if checker.is_full() {
        return;
    }
    if depth > MAX_NODE_DEPTH {
        let message = format!("The nodes are nested deeper than {MAX_NODE_DEPTH} levels.");
        checker.report(at, message);
        return;
    }
    let Some(fields) = checker.object(node, at) else {
        return;
    };
    for key in ["id", "type"] {
        checker.required(fields, key, Kind::Text, at);
    }
    for key in ["name", "ref", "componentId", "themeRef", "testId"] {
        checker.optional(fields, key, Kind::Text, at);
    }
    for key in ["props", "style", "responsive", "bindings", "events", "args"] {
        checker.optional(fields, key, Kind::Object, at);
    }

    check_visibility(fields, at, checker);

    let place = at.key("repeat");
    if let Some(Value::Object(repeat)) = checker.optional(fields, "repeat", Kind::Object, at) {
        checker.optional(repeat, "itemName", Kind::Text, &place);
        checker.optional(repeat, "useIndex", Kind::Flag, &place);
        let source = repeat.get("dataSource");
        let is_rows = |source: &Value| {
            source.is_array() || source.is_string() || param_path(source).is_some()
        };
        if source.is_some_and(|source| !is_rows(source)) {
            let message = "This must be a list, the name of a data source or a parameter.";
            checker.report(&place.key("dataSource"), message);
        }
    }

    let children = checker.optional(fields, "children", Kind::List, at);
    check_nodes(children, &at.key("children"), depth, checker);
    let place = at.key("slots");
    if let Some(Value::Object(slots)) = checker.optional(fields, "slots", Kind::Object, at) {
        for name in slots.keys() {
            let nodes = checker.optional(slots, name, Kind::List, &place);
            check_nodes(nodes, &place.key(name), depth, checker);
        }
    }
}

fn check_visibility(fields: &Map<String, Value>, at: &At<'_>, checker: &mut Checker) {
    let place = at.key("visibility");
    if let Some(Value::Object(visibility)) =
        checker.optional(fields, "visibility", Kind::Object, at)
    {
        let breakpoints = checker.optional(visibility, "breakpoints", Kind::List, &place);
        let names = breakpoints.and_then(Value::as_array).into_iter().flatten();
        let place = place.key("breakpoints");
        for (index, name) in names.enumerate() {
            let known = ["mobile", "tablet", "desktop", "wide"];
            checker.one_of(name, &known, &place.index(index));
        }
    }
}

/// What a definition holds besides its root node: its parameters and its variants.
fn check_component(definition: &Value, at: &At<'_>, checker: &mut Checker) {
    let Some(fields) = definition.as_object() else {
        return;
    };
    checker.optional(fields, "description", Kind::Text, at);

    let params = checker.optional(fields, "params", Kind::Object, at);
    let place = at.key("params");
    for (name, param) in params.and_then(Value::as_object).into_iter().flatten() {
        let place = &place.key(name);
        let Some(param) = checker.object(param, place) else {
            continue;
        };
        let types = ["string", "number", "boolean", "array", "object", "action"];
        match param.get("type") {
            Some(kind) => checker.one_of(kind, &types, &place.key("type")),
            None => checker.report(&place.key("type"), "This is missing."),
        }
        checker.optional(param, "description", Kind::Text, place);
        checker.optional(param, "required", Kind::Flag, place);
        if let Some(Value::Array(choices)) = checker.optional(param, "enum", Kind::List, place) {
            if choices.is_empty() || !choices.iter().all(Value::is_string) {
                let message = "This must be a list of strings that is not empty.";
                checker.report(&place.key("enum"), message);
            }
        }
        let known = ["type", "description", "enum", "default", "required"];
        checker.only(param, &known, place);
    }

    let variants = checker.optional(fields, "variants", Kind::Object, at);
    let place = at.key("variants");
    for (name, choices) in variants.and_then(Value::as_object).into_iter().flatten() {
        let place = place.key(name);
        let choices = checker.object(choices, &place);
        for (choice, nodes) in choices.into_iter().flatten() {
            let place = place.key(choice);
            let nodes = checker.object(nodes, &place);
            for (id, patch) in nodes.into_iter().flatten() {
                let place = &place.key(id);
                let Some(patch) = checker.object(patch, place) else {
                    continue;
                };
                for key in ["props", "style", "args"] {
                    checker.optional(patch, key, Kind::Object, place);
                }
                check_visibility(patch, place, checker);
                checker.optional(patch, "themeRef", Kind::Text, place);
                let known = ["props", "style", "args", "visibility", "themeRef"];
                checker.only(patch, &known, place);
            }
        }
    }
}

fn check_nodes(nodes: Option<&Value>, at: &At<'_>, depth: usize, checker: &mut Checker) {
    let nodes = nodes.and_then(Value::as_array).into_iter().flatten();
    for (index, node) in nodes.enumerate() {
        check_node(node, &at.index(index), depth + 1, checker);
    }
}

/// A document of the right shape and of a version this runtime reads.
#[derive(Debug, Clone)]
pub struct Document {
    value: Value,
}

impl Document {
    /// Reads a document from JSON text.
    ///
    /// # Errors
    ///
    /// As [`Document::from_value`], and `DOCUMENT_VALIDATION` for text that is not JSON.
    pub fn parse(text: &str) -> Result<Self, Error> {
        let value = serde_json::from_str(text).map_err(|error| {
            Error::new(
                ErrorCode::DocumentValidation,
                format!("The document cannot be read as JSON: {error}"),
            )
        })?;
        Self::from_value(value)
    }

    /// Takes a document that was read already.
    ///
    /// # Errors
    ///
    /// `DOCUMENT_VALIDATION` when it does not have the shape of a document (see
    /// [`validate_document`] for the whole list), and the errors of [`check_version`].
    pub fn from_value(value: Value) -> Result<Self, Error> {
        let problems = validate_document(&value);
        if let Some(first) = problems.first() {
            let place = if first.path.is_empty() {
                String::new()
            } else {
                format!("{}: ", first.path)
            };
            let more = match problems.len() {
                1 => String::new(),
                count => format!(" ({} more)", count - 1),
            };
            return Err(Error::new(
                ErrorCode::DocumentValidation,
                format!("{place}{}{more}", first.message),
            ));
        }
        check_version(&value["version"])?;
        Ok(Self { value })
    }

    /// The document as it was read.
    pub fn as_value(&self) -> &Value {
        &self.value
    }

    /// The `id` of the document.
    pub fn id(&self) -> &str {
        self.text("id")
    }

    /// The `name` of the document.
    pub fn name(&self) -> &str {
        self.text("name")
    }

    fn text(&self, key: &str) -> &str {
        self.value[key].as_str().unwrap_or_default()
    }

    pub(crate) fn root(&self) -> Option<&Map<String, Value>> {
        self.value["root"].as_object()
    }

    pub(crate) fn definition(&self, name: &str) -> Option<&Map<String, Value>> {
        self.value.get("definitions")?.get(name)?.as_object()
    }

    /// The data sources with a name that can be part of a path, in the order of the document.
    pub(crate) fn sources(&self) -> impl Iterator<Item = (&str, &Value)> {
        let sources = self.value.get("dataSources").and_then(Value::as_object);
        sources
            .into_iter()
            .flatten()
            .map(|(name, source)| (name.as_str(), source))
            .filter(|(name, _)| reserved_segment(name).is_none())
    }

    /// The `$query` of the data source `name`.
    pub(crate) fn query(&self, name: &str) -> Option<&Value> {
        if reserved_segment(name).is_some() {
            return None;
        }
        self.value.get("dataSources")?.get(name)?.get("$query")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_versions_as_the_specification_says() {
        for (version, code) in [
            (json!("1.0"), None),
            (json!("1.7"), None),
            (json!("1.0.3"), None),
            (json!("2.0"), Some(ErrorCode::UnsupportedVersion)),
            (json!("10.0"), Some(ErrorCode::UnsupportedVersion)),
            (json!("0.1"), Some(ErrorCode::UnsupportedVersion)),
            (json!("1"), Some(ErrorCode::MalformedVersion)),
            (json!("1.0.0.0"), Some(ErrorCode::MalformedVersion)),
            (json!("1.x"), Some(ErrorCode::MalformedVersion)),
            (json!("1.0 "), Some(ErrorCode::MalformedVersion)),
            (json!("1."), Some(ErrorCode::MalformedVersion)),
            (json!(1.0), Some(ErrorCode::MalformedVersion)),
        ] {
            assert_eq!(
                check_version(&version).err().map(|error| error.code),
                code,
                "{version}"
            );
        }
    }

    #[test]
    fn names_the_place_of_each_problem() {
        let problems = validate_document(&json!({
            "version": "1.0", "id": "d", "name": 5,
            "definitions": {"card": {"id": "c"}},
            "root": {"id": "r", "type": "Column", "children": [
                {"id": "a", "type": "Text", "props": []},
                {"id": "b", "type": "Row", "slots": {"end": [{"type": "Text"}]},
                 "visibility": {"breakpoints": ["phone"]}, "repeat": {"dataSource": 1}},
            ]},
        }));
        let paths: Vec<&str> = problems
            .iter()
            .map(|problem| problem.path.as_str())
            .collect();
        assert_eq!(
            paths,
            [
                "name",
                "definitions.card.type",
                "root.children[0].props",
                "root.children[1].visibility.breakpoints[0]",
                "root.children[1].repeat.dataSource",
                "root.children[1].slots.end[0].id",
            ]
        );
    }

    #[test]
    fn answers_for_a_document_that_is_deep_or_wrong_everywhere() {
        let deep = |levels| {
            (1..levels).fold(
                json!({"id": "n", "type": "Column"}),
                |inner, _| json!({"id": "n", "type": "Column", "children": [inner]}),
            )
        };
        let document =
            |root: Value| json!({"version": "1.0", "id": "d", "name": "d", "root": root});
        assert_eq!(validate_document(&document(deep(MAX_NODE_DEPTH))), []);
        assert_eq!(
            validate_document(&document(deep(MAX_NODE_DEPTH + 1))).len(),
            1
        );

        let wrong = json!({"id": "r", "type": "Column", "children": vec![json!({}); 20_000]});
        assert_eq!(
            validate_document(&document(wrong)).len(),
            crate::check::MAX_PROBLEMS
        );
    }
}
