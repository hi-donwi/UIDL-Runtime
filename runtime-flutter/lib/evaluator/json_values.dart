/// How the specification reads a JSON value as a boolean, as a number and as an equal value.
/// It names the rules of JavaScript (`Boolean()`, `Number()`, `===`), so they are written out here.
library;

/// What a path that leads to nothing gives. `null` is a value a document can hold.
class Missing {
  const Missing._();
}

const Missing missing = Missing._();

/// `Boolean(value)`: a list and an object count as true, empty or not.
bool isTrue(Object? value) {
  if (value == null || value is Missing) return false;
  if (value is bool) return value;
  if (value is num) return value != 0 && !value.isNaN;
  if (value is String) return value.isNotEmpty;
  return true;
}

/// `left === right`: plain values by value, and objects and lists only when both are the same one
/// in memory. A missing value equals a missing value and nothing else.
bool strictEquals(Object? left, Object? right) {
  if (left is num && right is num) return left.toDouble() == right.toDouble();
  if (left is Map || left is List) return identical(left, right);
  return left == right;
}

/// `Number(value)`, or `null` when that is not a finite number.
double? toNumber(Object? value) {
  if (value == null) return 0;
  if (value is bool) return value ? 1 : 0;
  if (value is num) return _finite(value.toDouble());
  if (value is String) return textToNumber(value);
  // A list is read as its text, so a list of one value reads as that value.
  if (value is List) {
    if (value.isEmpty) return 0;
    if (value.length == 1 && value.first is! bool) return toNumber(value.first);
  }
  return null;
}

// `\s` is the white space that `String.prototype.trim` removes.
final RegExp _outerSpace = RegExp(r'^\s+|\s+$');
final RegExp _decimal = RegExp(r'^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$');
final RegExp _bareDot = RegExp(r'\.(?=[eE]|$)');
final RegExp _otherBase = RegExp(r'^0(?:[xX]([0-9a-fA-F]+)|[oO]([0-7]+)|[bB]([01]+))$');

/// `Number(text)`, or `null` when that is not a finite number.
double? textToNumber(String text) {
  final trimmed = text.replaceAll(_outerSpace, '');
  if (trimmed.isEmpty) return 0;
  // `double.parse` also reads "NaN" and "Infinity", and does not read "5.".
  if (_decimal.hasMatch(trimmed)) return _finite(double.parse(trimmed.replaceFirst(_bareDot, '')));
  final match = _otherBase.firstMatch(trimmed);
  if (match == null) return null;
  for (final (group, radix) in const [(1, 16), (2, 8), (3, 2)]) {
    final digits = match.group(group);
    if (digits != null) return _finite(BigInt.parse(digits, radix: radix).toDouble());
  }
  return null;
}

/// Whether [text] holds nothing but white space.
bool isBlank(String text) => text.replaceAll(_outerSpace, '').isEmpty;

double? _finite(double value) => value.isFinite ? value : null;

const double _largestExact = 9007199254740992;

/// The JSON value of a computed number. A whole number has no fraction, so that it shows as `5`
/// and not as `5.0`. JSON has no value for a result that is not finite, so that is `null`.
num? jsonNumber(double value) {
  if (!value.isFinite) return null;
  return value == value.truncateToDouble() && value.abs() <= _largestExact ? value.toInt() : value;
}
