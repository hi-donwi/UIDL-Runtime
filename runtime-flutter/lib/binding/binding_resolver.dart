import '../evaluator/json_values.dart';

const List<String> renderScopePrefixes = ['local', 'state', 'session', 'route', 'data', 'event'];

final RegExp bindPrefixPattern = RegExp(r'^(local|state|session|route|data|event)(\..+)?$');

bool isBindPath(String path) {
  return bindPrefixPattern.hasMatch(path);
}

/// Whether [key] names a member of a host language's object and no key of the model (ADR-0013).
bool isReservedSegment(String key) =>
    key == '__proto__' || key == 'constructor' || key == 'prototype';

/// The value at [path] below [obj], or `null` where the path leads to nothing.
dynamic getByPath(dynamic obj, String path) => _orNull(_below(obj, path));

dynamic _orNull(Object? value) => value is Missing ? null : value;

Object? _below(Object? value, String path) {
  var current = value;
  for (final key in path.split('.')) {
    if (isReservedSegment(key)) return missing;
    current = childOf(current, key);
    if (current is Missing) return missing;
  }
  return current;
}

/// What [value] holds under [key]: an object by its key, and a list by a position such as `0`.
Object? childOf(Object? value, String key) {
  if (value is Map) return value.containsKey(key) ? value[key] : missing;
  if (value is List) {
    // Only the way JSON writes a number names a position: `1`, and not `01` or `+1`.
    final index = int.tryParse(key);
    if (index != null && index >= 0 && index < value.length && '$index' == key) return value[index];
  }
  return missing;
}

/// Writes [value] into [obj] at [path]. The maps on the way are copied and never written to, so
/// a document keeps the state it was written with, also when that is constant.
void setByPath(Map<String, dynamic> obj, String path, dynamic value) {
  final keys = path.split('.');
  final lastKey = keys.removeLast();
  Map<String, dynamic> current = obj;

  for (final key in keys) {
    final under = current[key];
    current = current[key] = <String, dynamic>{
      if (under is Map) ...under.cast<String, dynamic>(),
    };
  }

  current[lastKey] = value;
}

/// The value of a binding path such as `state.user.name`, or `null` for a path that leads to
/// nothing (`spec/semantics/bindings.md`). `event` is in the scope only while an action runs.
dynamic resolvePath(String path, Map<String, dynamic> scope) => _orNull(findPath(path, scope));

/// As [resolvePath], with [missing] for a path that leads to nothing.
Object? findPath(String path, Map<String, dynamic> scope) {
  if (path == 'event') return childOf(scope, path);
  final dot = path.indexOf('.');
  final prefix = dot < 0 ? path : path.substring(0, dot);
  // Documents for earlier versions of this runtime name the item of a repeat without its scope,
  // such as `item.name`.
  if (!renderScopePrefixes.contains(prefix)) return _below(childOf(scope, 'local'), path);
  return dot < 0 ? missing : _below(childOf(scope, prefix), path.substring(dot + 1));
}

dynamic resolveBinding(dynamic value, Map<String, dynamic> scope) {
  if (value is Map && value.containsKey(r'$bind')) {
    final bindPath = value[r'$bind'];
    if (bindPath is String) {
      return resolvePath(bindPath, scope);
    }
  }
  return value;
}
