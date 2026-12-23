//! How the specification reads a JSON value as a boolean, as a number and as an equal value.
//! It names the rules of JavaScript (`Boolean()`, `Number()`, `===`), so they are written out here.

use serde_json::Value;

/// `Boolean(value)`. `None` is a missing value.
pub(crate) fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(flag)) => *flag,
        Some(Value::Number(number)) => number.as_f64().is_some_and(|number| number != 0.0),
        Some(Value::String(text)) => !text.is_empty(),
        Some(Value::Array(_) | Value::Object(_)) => true,
    }
}

/// `Number(value)`, or `None` when that is not a finite number.
pub(crate) fn to_number(value: Option<&Value>) -> Option<f64> {
    let mut value = value?;
    // A list is read as its text, so a list of one value reads as that value.
    let mut in_list = false;
    while let Value::Array(items) = value {
        match items.as_slice() {
            [] => return Some(0.0),
            [only] => value = only,
            _ => return None,
        }
        in_list = true;
    }
    match value {
        Value::Null => Some(0.0),
        Value::Bool(flag) if !in_list => Some(f64::from(u8::from(*flag))),
        Value::Number(number) => number.as_f64().filter(|number| number.is_finite()),
        Value::String(text) => text_to_number(text),
        _ => None,
    }
}

/// `Number(text)`, or `None` when that is not a finite number.
pub(crate) fn text_to_number(text: &str) -> Option<f64> {
    let text = trim(text);
    if text.is_empty() {
        return Some(0.0);
    }
    if let Some((radix, digits)) = radix_digits(text) {
        return whole_number(digits, radix);
    }
    // `f64::from_str` also reads "inf", "nan" and "infinity", which are not finite numbers here.
    let decimal = |byte: u8| matches!(byte, b'0'..=b'9' | b'+' | b'-' | b'.' | b'e' | b'E');
    if !text.bytes().all(decimal) {
        return None;
    }
    text.parse::<f64>().ok().filter(|number| number.is_finite())
}

/// `text.trim()`: the white space of Unicode with the byte order mark and without U+0085.
pub(crate) fn trim(text: &str) -> &str {
    text.trim_matches(|c: char| c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}'))
}

fn radix_digits(text: &str) -> Option<(u32, &str)> {
    let digits = text.strip_prefix('0')?;
    let radix = match digits.chars().next()? {
        'x' | 'X' => 16,
        'o' | 'O' => 8,
        'b' | 'B' => 2,
        _ => return None,
    };
    Some((radix, &digits[1..]))
}

fn whole_number(digits: &str, radix: u32) -> Option<f64> {
    if digits.is_empty() || !digits.chars().all(|digit| digit.is_digit(radix)) {
        return None;
    }
    let number = u128::from_str_radix(digits, radix).map_or_else(
        |_| {
            digits.chars().fold(0.0, |number, digit| {
                number * f64::from(radix) + f64::from(digit.to_digit(radix).unwrap_or(0))
            })
        },
        |number| number as f64,
    );
    Some(number).filter(|number: &f64| number.is_finite())
}

/// The JSON value of a computed number. A whole number is written without a fraction, as
/// JavaScript writes it. JSON has no value for a result that is not finite, so that is `null`.
pub(crate) fn number(value: f64) -> Value {
    const LARGEST_EXACT: f64 = 9_007_199_254_740_992.0;
    if value.fract() == 0.0 && value.abs() <= LARGEST_EXACT {
        Value::from(value as i64)
    } else {
        Value::from(value)
    }
}

/// `left === right`: plain values by value, and objects and lists only when both are the same
/// one in memory. A missing value equals a missing value and nothing else.
pub(crate) fn strict_equal(left: Option<&Value>, right: Option<&Value>) -> bool {
    match (left, right) {
        (None, None) => true,
        (Some(Value::Null), Some(Value::Null)) => true,
        (Some(Value::Bool(left)), Some(Value::Bool(right))) => left == right,
        // `1` and `1.0` are one number, which `serde_json` keeps apart.
        (Some(Value::Number(left)), Some(Value::Number(right))) => left.as_f64() == right.as_f64(),
        (Some(Value::String(left)), Some(Value::String(right))) => left == right,
        (Some(left @ Value::Array(_)), Some(right @ Value::Array(_)))
        | (Some(left @ Value::Object(_)), Some(right @ Value::Object(_))) => {
            std::ptr::eq(left, right)
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_text_as_javascript_does() {
        for (text, number) in [
            ("5", Some(5.0)),
            (" 5\n", Some(5.0)),
            ("\u{feff}5\u{a0}", Some(5.0)),
            ("", Some(0.0)),
            ("  ", Some(0.0)),
            ("-0.5e1", Some(-5.0)),
            ("+.5", Some(0.5)),
            ("5.", Some(5.0)),
            ("0x1F", Some(31.0)),
            ("0b101", Some(5.0)),
            ("0O17", Some(15.0)),
            ("0x", None),
            ("0x+5", None),
            ("-0x5", None),
            (".", None),
            ("1_000", None),
            ("1,5", None),
            ("1e999", None),
            ("Infinity", None),
            ("inf", None),
            ("nan", None),
            ("\u{85}5", None),
            ("abc", None),
        ] {
            assert_eq!(text_to_number(text), number, "{text:?}");
        }
    }

    #[test]
    fn reads_other_values_as_javascript_does() {
        for (value, number) in [
            (json!(null), Some(0.0)),
            (json!(true), Some(1.0)),
            (json!([]), Some(0.0)),
            (json!([[7]]), Some(7.0)),
            (json!(["7"]), Some(7.0)),
            (json!([null]), Some(0.0)),
            (json!([true]), None),
            (json!([1, 2]), None),
            (json!({}), None),
        ] {
            assert_eq!(to_number(Some(&value)), number, "{value}");
        }
        assert_eq!(to_number(None), None);
    }

    #[test]
    fn writes_a_whole_number_without_a_fraction() {
        assert_eq!(number(3.0).to_string(), "3");
        assert_eq!(number(-0.0).to_string(), "0");
        assert_eq!(number(0.5).to_string(), "0.5");
        assert_eq!(number(f64::INFINITY), Value::Null);
    }
}
