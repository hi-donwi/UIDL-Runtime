import '../evaluator/json_values.dart';
import '../spec/errors.dart';

/// `param` leads to a value only in the content of a definition, which an instance gets with its
/// arguments in place (ADR-0029).
const List<String> renderScopePrefixes = ['local', 'state', 'session', 'route', 'data', 'event', 'param'];

final RegExp bindPrefixPattern = RegExp(r'^(local|state|session|route|data|event|param)(\..+)?$');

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

/// Writes [value] into [obj] at [path]. The maps and the lists on the way are copied and never
/// written to, so a document keeps the state it was written with, also when that is constant.
///
/// A list has a place for each of its items and for one after the last. Any other key in a list is
/// refused with `INVALID_STATE`, before anything is written.
void setByPath(Map<String, dynamic> obj, String path, dynamic value) {
  final keys = path.split('.');
  final containers = <Object?>[];
  Object? under = obj[keys.first];
  for (final key in keys.skip(1)) {
    final next = childOf(under, key);
    if (under is List && next is Missing && key != '${under.length}') {
      throw UidlException(
        code: UidlErrorCodes.invalidState,
        message: 'State path "$path" is refused: a list of ${under.length} items has no place "$key".',
      );
    }
    containers.add(under);
    under = next;
  }
  Object? written = value;
  for (var index = containers.length - 1; index >= 0; index--) {
    written = _withEntry(containers[index], keys[index + 1], written);
  }
  obj[keys.first] = written;
}

/// A copy of [container] that holds [value] under [key]. What is no container becomes a map.
Object _withEntry(Object? container, String key, Object? value) {
  if (container is List) {
    final position = int.parse(key);
    return <dynamic>[...container.take(position), value, ...container.skip(position + 1)];
  }
  return <String, dynamic>{if (container is Map) ...container.cast<String, dynamic>(), key: value};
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
