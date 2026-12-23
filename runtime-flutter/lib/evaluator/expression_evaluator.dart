import '../binding/binding_resolver.dart';
import '../spec/constants.dart';
import 'json_values.dart';

/// Evaluates the expressions of `spec/semantics/expressions.md`.
///
/// It is total: a missing value, an operand of the wrong kind and a node the grammar does not know
/// give `null`, never an exception. So does the whole of an expression that is nested deeper than
/// [maxExpressionDepth].
class ExpressionEvaluator {
  static dynamic evaluate(dynamic expr, Map<String, dynamic> scope) {
    final value = _resolve(expr, scope);
    return value is Missing ? null : value;
  }

  static bool evaluateCondition(dynamic expr, Map<String, dynamic> scope) {
    return isTrue(_resolve(expr, scope));
  }

  static Object? _resolve(Object? expr, Map<String, dynamic> scope) {
    try {
      return _evaluateAt(expr, scope, 0);
    } on _TooDeep {
      return missing;
    }
  }

  static Object? _evaluateAt(Object? expr, Map<String, dynamic> scope, int depth) {
    if (depth > maxExpressionDepth) throw const _TooDeep();
    // A list is no expression, and a plain value is itself.
    if (expr is List) return missing;
    if (expr is! Map) return expr;

    if (expr.containsKey('literal')) return expr['literal'];
    if (expr.length == 1) {
      final bound = expr[r'$bind'];
      if (bound is String) return findPath(bound, scope);
      if (expr.containsKey(r'$expr')) return _evaluateAt(expr[r'$expr'], scope, depth + 1);
    }
    final path = expr['path'];
    if (path is String) return findPath(path, scope);
    if (expr.containsKey('agg') && expr.containsKey('over')) return _aggregate(expr, scope);
    if (expr.containsKey('op')) return _canonical(expr, scope, depth + 1);
    return _keyed(expr, scope, depth + 1);
  }

  /// The shapes that name their operator, such as `{"op": "eq", "left": ..., "right": ...}`.
  static Object? _canonical(Map node, Map<String, dynamic> scope, int depth) {
    Object? operand(String key, [String? earlier, String? earliest]) {
      for (final name in [key, earlier, earliest]) {
        if (name != null && node.containsKey(name)) return node[name];
      }
      return missing;
    }

    final op = _earlierOps[node['op']] ?? node['op'];
    return switch (op) {
      'not' => !isTrue(_evaluateAt(operand('v', 'right', 'left'), scope, depth)),
      'if' => _apply(op, [operand('test', 'condition'), operand('then'), operand('else')], scope, depth),
      _ => _apply(op, [operand('left'), operand('right')], scope, depth),
    };
  }

  /// Names that documents for earlier versions of this runtime hold, beside `condition` for `test`
  /// and `right` or `left` for `v`. The specification has none of them, nor has another runtime.
  static const Map<String, String> _earlierOps = {'ne': 'neq', 'ternary': 'if'};

  static const Map<String, String> _keyedOps = {
    '==': 'eq',
    '!=': 'neq',
    'and': 'and',
    'or': 'or',
    'not': 'not',
    'if': 'if',
    '??': 'coalesce',
  };

  /// The shapes that have their operator as a key, such as `{"==": [left, right]}`.
  static Object? _keyed(Map node, Map<String, dynamic> scope, int depth) {
    for (final MapEntry(key: key, value: op) in _keyedOps.entries) {
      if (!node.containsKey(key)) continue;
      final operands = node[key];
      if (op == 'not') return !isTrue(_evaluateAt(operands, scope, depth));
      return operands is List ? _apply(op, operands, scope, depth) : missing;
    }
    return missing;
  }

  static Object? _apply(Object? op, List operands, Map<String, dynamic> scope, int depth) {
    Object? value(int index) =>
        _evaluateAt(index < operands.length ? operands[index] : missing, scope, depth);

    // Both operands as numbers, or `null` when one of them is not a finite number.
    Object? numbers(Object? Function(double left, double right) compute) {
      final left = toNumber(value(0));
      final right = toNumber(value(1));
      return left == null || right == null ? null : compute(left, right);
    }

    switch (op) {
      case 'eq':
        return strictEquals(value(0), value(1));
      case 'neq':
        return !strictEquals(value(0), value(1));
      case 'gt':
        return numbers((left, right) => left > right);
      case 'gte':
        return numbers((left, right) => left >= right);
      case 'lt':
        return numbers((left, right) => left < right);
      case 'lte':
        return numbers((left, right) => left <= right);
      case 'add':
        return numbers((left, right) => jsonNumber(left + right));
      case 'subtract':
        return numbers((left, right) => jsonNumber(left - right));
      case 'multiply':
        return numbers((left, right) => jsonNumber(left * right));
      case 'divide':
        // Dividing by zero is not finite, and `jsonNumber` writes that as `null`.
        return numbers((left, right) => jsonNumber(left / right));
      case 'and':
        return isTrue(value(0)) && isTrue(value(1));
      case 'or':
        return isTrue(value(0)) || isTrue(value(1));
      case 'if':
        return value(isTrue(value(0)) ? 1 : 2);
      case 'coalesce':
        final first = value(0);
        return first == null || first is Missing ? value(1) : first;
      case 'contains':
        return _contains(value(0), value(1));
      case 'startsWith':
        final text = value(0);
        final prefix = value(1);
        return text is String && prefix is String ? text.startsWith(prefix) : null;
      default:
        return missing;
    }
  }

  static bool? _contains(Object? container, Object? value) {
    if (container is List) return container.any((item) => strictEquals(item, value));
    if (container is String && value is String) return container.contains(value);
    return null;
  }

  /// Reduces one field of the rows of a collection. A row that holds no number there is skipped.
  static Object? _aggregate(Map node, Map<String, dynamic> scope) {
    final reducer = node['agg'];
    if (reducer != 'sum' && reducer != 'count' && reducer != 'avg') return missing;

    final over = node['over'];
    final source = over is String ? findPath(over, scope) : null;
    final rows = source is List ? source : const [];
    if (reducer == 'count') return rows.length;
    final field = node['field'];
    if (field is! String) return 0;

    var total = 0.0;
    var count = 0;
    for (final row in rows) {
      final value = childOf(row, field);
      final number = switch (value) {
        num() => toNumber(value),
        String() => isBlank(value) ? null : textToNumber(value),
        _ => null,
      };
      if (number == null) continue;
      total += number;
      count += 1;
    }
    return jsonNumber(reducer == 'avg' && count > 0 ? total / count : total);
  }
}

/// The expression is nested too deep.
class _TooDeep implements Exception {
  const _TooDeep();
}

/// As [ExpressionEvaluator.evaluate], with [missing] for an expression that leads to nothing.
Object? evaluateOrMissing(Object? expr, Map<String, dynamic> scope) => ExpressionEvaluator._resolve(expr, scope);
