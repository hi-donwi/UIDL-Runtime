use std::borrow::Cow;

use serde_json::{Map, Value};

use crate::json::{number, strict_equal, text_to_number, to_number, trim, truthy};
use crate::scope::{child, Scope};

/// How deep an expression may be nested. A deeper one evaluates to nothing.
pub const MAX_EXPR_DEPTH: usize = 64;

/// What an expression gives. `None` is the `undefined` of the specification.
type Evaluated<'a> = Option<Cow<'a, Value>>;

/// The expression is nested deeper than [`MAX_EXPR_DEPTH`].
struct TooDeep;

/// Evaluates an expression of `spec/semantics/expressions.md`.
///
/// It is total: a missing value, an operand of the wrong kind and a node the grammar does not
/// know give `None` or `null`, never an error or a panic. An object or a list is borrowed from
/// the expression or from the scope, so `eq` can tell whether two are the same one.
pub fn evaluate<'a>(expr: &'a Value, scope: &Scope<'a>) -> Option<Cow<'a, Value>> {
    evaluate_at(Some(expr), scope, 0).unwrap_or(None)
}

/// Whether a condition is met: whether the expression gives a value that counts as true.
pub fn is_met(condition: &Value, scope: &Scope<'_>) -> bool {
    truthy(evaluate(condition, scope).as_deref())
}

fn evaluate_at<'a>(
    expr: Option<&'a Value>,
    scope: &Scope<'a>,
    depth: usize,
) -> Result<Evaluated<'a>, TooDeep> {
    if depth > MAX_EXPR_DEPTH {
        return Err(TooDeep);
    }
    let node = match expr {
        Some(Value::Object(node)) => node,
        // A list is no expression, and a plain value is itself.
        Some(Value::Array(_)) | None => return Ok(None),
        Some(plain) => return Ok(Some(Cow::Borrowed(plain))),
    };
    let next = depth + 1;

    if let Some(literal) = node.get("literal") {
        return Ok(Some(Cow::Borrowed(literal)));
    }
    if node.len() == 1 {
        if let Some(Value::String(path)) = node.get("$bind") {
            return Ok(scope.resolve(path));
        }
        if let Some(wrapped) = node.get("$expr") {
            return evaluate_at(Some(wrapped), scope, next);
        }
    }
    if let Some(Value::String(path)) = node.get("path") {
        return Ok(scope.resolve(path));
    }
    if let (Some(reducer), Some(over)) = (node.get("agg"), node.get("over")) {
        return Ok(aggregate(reducer, over, node.get("field"), scope));
    }
    if let Some(op) = node.get("op") {
        let Value::String(op) = op else {
            return Ok(None);
        };
        return operation(op, node, scope, next);
    }
    keyed(node, scope, next)
}

/// The shapes that name their operator as a key, such as `{"==": [left, right]}`.
fn keyed<'a>(
    node: &'a Map<String, Value>,
    scope: &Scope<'a>,
    depth: usize,
) -> Result<Evaluated<'a>, TooDeep> {
    for key in ["==", "!=", "and", "or", "not", "if", "??"] {
        let Some(operands) = node.get(key) else {
            continue;
        };
        if key == "not" {
            let value = evaluate_at(Some(operands), scope, depth)?;
            return Ok(flag(!truthy(value.as_deref())));
        }
        let Value::Array(operands) = operands else {
            return Ok(None);
        };
        let op = match key {
            "==" => "eq",
            "!=" => "neq",
            "??" => "coalesce",
            other => other,
        };
        let operands = [operands.first(), operands.get(1), operands.get(2)];
        return apply(op, operands, scope, depth);
    }
    Ok(None)
}

/// The canonical shapes, such as `{"op": "eq", "left": ..., "right": ...}`.
fn operation<'a>(
    op: &str,
    node: &'a Map<String, Value>,
    scope: &Scope<'a>,
    depth: usize,
) -> Result<Evaluated<'a>, TooDeep> {
    let operands = match op {
        "not" => {
            let value = evaluate_at(node.get("v"), scope, depth)?;
            return Ok(flag(!truthy(value.as_deref())));
        }
        "if" => [node.get("test"), node.get("then"), node.get("else")],
        _ => [node.get("left"), node.get("right"), None],
    };
    apply(op, operands, scope, depth)
}

fn apply<'a>(
    op: &str,
    [first, second, third]: [Option<&'a Value>; 3],
    scope: &Scope<'a>,
    depth: usize,
) -> Result<Evaluated<'a>, TooDeep> {
    let operand = |expr| evaluate_at(expr, scope, depth);
    // Both operands as numbers, or `null` when one of them is not a finite number.
    let numbers = |apply: fn(f64, f64) -> Value| -> Result<Evaluated<'a>, TooDeep> {
        let left = to_number(operand(first)?.as_deref());
        let right = to_number(operand(second)?.as_deref());
        Ok(match (left, right) {
            (Some(left), Some(right)) => Some(Cow::Owned(apply(left, right))),
            _ => null(),
        })
    };

    match op {
        "eq" | "neq" => {
            let left = operand(first)?;
            let right = operand(second)?;
            let equal = strict_equal(left.as_deref(), right.as_deref());
            Ok(flag(equal == (op == "eq")))
        }
        "gt" => numbers(|left, right| Value::Bool(left > right)),
        "gte" => numbers(|left, right| Value::Bool(left >= right)),
        "lt" => numbers(|left, right| Value::Bool(left < right)),
        "lte" => numbers(|left, right| Value::Bool(left <= right)),
        "add" => numbers(|left, right| number(left + right)),
        "subtract" => numbers(|left, right| number(left - right)),
        "multiply" => numbers(|left, right| number(left * right)),
        // Dividing by zero is not finite, and `number` writes that as `null`.
        "divide" => numbers(|left, right| number(left / right)),
        "and" => Ok(flag(
            truthy(operand(first)?.as_deref()) && truthy(operand(second)?.as_deref()),
        )),
        "or" => Ok(flag(
            truthy(operand(first)?.as_deref()) || truthy(operand(second)?.as_deref()),
        )),
        "if" => {
            let met = truthy(operand(first)?.as_deref());
            operand(if met { second } else { third })
        }
        "coalesce" => match operand(first)? {
            Some(value) if !value.is_null() => Ok(Some(value)),
            _ => operand(second),
        },
        "contains" => {
            let container = operand(first)?;
            let value = operand(second)?;
            Ok(contains(container.as_deref(), value.as_deref()))
        }
        "startsWith" => {
            let text = operand(first)?;
            let prefix = operand(second)?;
            Ok(match (text.as_deref(), prefix.as_deref()) {
                (Some(Value::String(text)), Some(Value::String(prefix))) => {
                    flag(text.starts_with(prefix.as_str()))
                }
                _ => null(),
            })
        }
        _ => Ok(None),
    }
}

fn contains<'a>(container: Option<&Value>, value: Option<&Value>) -> Evaluated<'a> {
    match (container, value) {
        (Some(Value::Array(items)), value) => {
            flag(items.iter().any(|item| strict_equal(Some(item), value)))
        }
        (Some(Value::String(text)), Some(Value::String(part))) => {
            flag(text.contains(part.as_str()))
        }
        _ => null(),
    }
}

/// Reduces one field of the rows of a collection. A row that holds no number there is skipped.
fn aggregate<'a>(
    reducer: &Value,
    over: &Value,
    field: Option<&Value>,
    scope: &Scope<'a>,
) -> Evaluated<'a> {
    let reducer = reducer.as_str()?;
    if !matches!(reducer, "sum" | "count" | "avg") {
        return None;
    }
    let collection = over.as_str().and_then(|path| scope.resolve(path));
    let rows = match collection.as_deref() {
        Some(Value::Array(rows)) => rows.as_slice(),
        _ => &[],
    };
    if reducer == "count" {
        return Some(Cow::Owned(Value::from(rows.len())));
    }
    let Some(field) = field.and_then(Value::as_str) else {
        return Some(Cow::Owned(Value::from(0)));
    };

    let (mut total, mut count) = (0.0, 0_usize);
    for value in rows.iter().filter_map(|row| child(row, field)) {
        let value = match value {
            Value::Number(number) => number.as_f64(),
            Value::String(text) if !trim(text).is_empty() => text_to_number(text),
            _ => None,
        };
        if let Some(value) = value {
            total += value;
            count += 1;
        }
    }
    if reducer == "avg" && count > 0 {
        total /= count as f64;
    }
    Some(Cow::Owned(number(total)))
}

fn flag<'a>(value: bool) -> Evaluated<'a> {
    Some(Cow::Owned(Value::Bool(value)))
}

fn null<'a>() -> Evaluated<'a> {
    Some(Cow::Owned(Value::Null))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn value_of(expr: &Value, scopes: &Value) -> Option<Value> {
        evaluate(expr, &Scope::from_value(scopes)).map(Cow::into_owned)
    }

    #[test]
    fn skips_a_row_without_a_number_in_an_aggregate() {
        let scopes = json!({"data": {"rows": [
            {"total": 1.5}, {"total": "2.5"}, {"total": ""}, {"total": null}, {"total": "x"}, 7, {}
        ]}});
        let of = |agg: &str| {
            let expr = json!({"agg": agg, "over": "data.rows", "field": "total"});
            value_of(&expr, &scopes)
        };
        assert_eq!(of("sum"), Some(json!(4)));
        assert_eq!(of("avg"), Some(json!(2)));
        assert_eq!(of("count"), Some(json!(7)));
        assert_eq!(of("max"), None);
        let missing = json!({"agg": "avg", "over": "data.none", "field": "total"});
        assert_eq!(value_of(&missing, &scopes), Some(json!(0)));
    }

    #[test]
    fn a_value_equals_itself_and_no_copy_of_itself() {
        let scopes = json!({"state": {"a": {"x": 1}, "b": {"x": 1}, "list": [{"x": 1}]}});
        let of = |op: &str, left: &str, right: &str| {
            let expr = json!({"op": op, "left": {"$bind": left}, "right": {"$bind": right}});
            value_of(&expr, &scopes)
        };
        assert_eq!(of("eq", "state.a", "state.a"), Some(json!(true)));
        assert_eq!(of("eq", "state.a", "state.b"), Some(json!(false)));
        assert_eq!(of("eq", "state.none", "state.gone"), Some(json!(true)));
        assert_eq!(
            of("contains", "state.list", "state.list.0"),
            Some(json!(true))
        );
        assert_eq!(of("contains", "state.list", "state.a"), Some(json!(false)));
    }

    #[test]
    fn gives_nothing_for_what_the_grammar_does_not_know() {
        for expr in [
            json!({}),
            json!([]),
            json!([1]),
            json!({"op": "power", "left": 1, "right": 2}),
            json!({"op": 5}),
            json!({"==": 1}),
            json!({"$bind": 5}),
            json!({"$bind": "event.value"}),
            json!({"path": "user.name"}),
        ] {
            assert_eq!(value_of(&expr, &json!({})), None, "{expr}");
        }
    }

    #[test]
    fn gives_nothing_for_an_expression_that_is_too_deep() {
        let nested = |levels| (0..levels).fold(json!(true), |inner, _| json!({"not": inner}));
        assert_eq!(value_of(&nested(64), &json!({})), Some(json!(true)));
        assert_eq!(value_of(&nested(65), &json!({})), None);
        // The part that is too deep is never reached, so it does not matter.
        let skipped = json!({"op": "or", "left": true, "right": nested(80)});
        assert_eq!(value_of(&skipped, &json!({})), Some(json!(true)));
    }
}
