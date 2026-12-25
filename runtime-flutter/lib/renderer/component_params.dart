import '../binding/binding_resolver.dart';
import '../evaluator/expression_evaluator.dart';
import '../model/node.dart';
import '../spec/constants.dart';
import '../spec/errors.dart';

/// The parameters of a component (`docs/adr/0029-a-component-takes-parameters.md`). A definition
/// declares them, an instance gives their arguments, and the content of the definition reads
/// them as `param.<name>`.
///
/// An instance gets a copy of the definition in which every parameter is replaced by its
/// argument, so the rest of the renderer knows nothing of parameters, and a node that was given
/// to another instance keeps the arguments of the place where it was written.

/// How many JSON values the actions of one pass may be copied to. An instance can give the
/// actions it was given twice, so a small document could make them very many.
const int _maxCopiedValues = 1000000;

/// How deep the JSON of an action may be nested.
const int _maxCopiedDepth = 512;

/// What the actions of one pass may still be copied to.
class CopyBudget {
  int _left = _maxCopiedValues;

  void _take(int size) {
    _left -= size;
    if (_left < 0) throw _tooLarge('are more than $_maxCopiedValues values');
  }

  /// Takes the JSON values that [actions] are, and gives how many they are.
  int _weigh(List<dynamic> actions) {
    var size = 0;
    void weigh(Object? value, int depth) {
      size += 1;
      _take(1);
      _checkDepth(depth);
      if (value is Map) {
        for (final field in value.values) {
          weigh(field, depth + 1);
        }
      } else if (value is List) {
        for (final item in value) {
          weigh(item, depth + 1);
        }
      }
    }

    for (final action in actions) {
      weigh(action, 1);
    }
    return size;
  }
}

UidlException _tooLarge(String problem) => UidlException(
      code: UidlErrorCodes.render,
      message: 'The actions that components are given $problem.',
    );

void _checkDepth(int depth) {
  if (depth > _maxCopiedDepth) throw _tooLarge('are nested deeper than $_maxCopiedDepth levels');
}

/// What an instance gave for a parameter.
sealed class _Argument {
  const _Argument();
}

/// What the document wrote stands where the parameter is read, as if it had been written there.
/// What was computed is data, and is never read as a binding, an expression or an action.
class _Value extends _Argument {
  final Object value;
  final bool isWritten;

  const _Value(this.value, {required this.isWritten});
}

class _Actions extends _Argument {
  final List<dynamic> actions;

  /// How many JSON values the actions are.
  final int size;

  const _Actions(this.actions, this.size);
}

/// The rows of a `repeat` that a parameter gives by the name of their data source. It is only a
/// name: this runtime also reads a path that a document writes there, and never one that is data.
class DataSourceName {
  final String name;

  const DataSourceName(this.name);

  Object? rowsIn(Map<String, dynamic> scope) {
    final data = scope['data'];
    return data is Map ? data[name] : null;
  }
}

/// Whether a value is worked out when it is read, as a prop is: a `$bind` or an `$expr`.
bool _isResolvable(Object? value) => value is Map && (value.containsKey(r'$bind') || value.containsKey(r'$expr'));

bool _isParamPath(Object? path) => path is String && path.startsWith('param.');

/// The path of a value that is a reference to a parameter, such as `param.title`.
String? _paramPathOf(Object? value) {
  final path = value is Map ? value[r'$bind'] : null;
  return _isParamPath(path) ? path as String : null;
}

List<dynamic> _actionList(Object? actions) => actions is List ? actions : [actions];

/// The content of [definition] for [instance]: the choices of its variants merged into the nodes
/// they name, and every parameter replaced by its argument. The arguments are read as props are,
/// in the [scope] the instance stands in.
UidlNode contentFor(
  UidlDefinition definition,
  UidlNode instance,
  Map<String, dynamic> scope,
  Map<String, UidlNode> definitions,
  CopyBudget budget,
) {
  final declared = definition.params;
  if (declared == null) return definition;

  final arguments = <String, _Argument>{};
  for (final MapEntry(key: name, value: parameter) in declared.entries) {
    if (parameter is! Map) continue;
    final given = instance.args?[name];
    final argument = parameter['type'] == 'action'
        ? _actionsOf(given ?? parameter['default'], budget)
        : _valueOf(given, parameter['default'], scope);
    if (argument != null) arguments[name] = argument;
  }
  return _Binder(arguments, _patchesOf(definition.variants, arguments), definitions, budget).node(definition);
}

/// The document writes the actions of a component. A value from the state never becomes one.
_Argument? _actionsOf(Object? value, CopyBudget budget) {
  if (value is! Map && value is! List || _isResolvable(value)) return null;
  final actions = _actionList(value);
  return _Actions(actions, budget._weigh(actions));
}

_Argument? _valueOf(Object? given, Object? standIn, Map<String, dynamic> scope) {
  if (_isResolvable(given)) {
    final value = resolveValue(given, scope);
    if (value != null) return _Value(value as Object, isWritten: false);
  } else if (given != null) {
    return _Value(given, isWritten: true);
  }
  return standIn == null ? null : _Value(standIn, isWritten: true);
}

/// The value of a prop or an argument: what its binding or expression gives, or itself.
dynamic resolveValue(dynamic value, Map<String, dynamic> scope) {
  if (value is! Map) return value;
  if (value.containsKey(r'$bind')) return resolveBinding(value, scope);
  if (value.containsKey(r'$expr')) return ExpressionEvaluator.evaluate(value, scope);
  return value;
}

/// What the variants of a definition change for these arguments, by the id of the node.
Map<String, List<Map<String, dynamic>>> _patchesOf(Map<String, dynamic>? variants, Map<String, _Argument> arguments) {
  final patches = <String, List<Map<String, dynamic>>>{};
  for (final MapEntry(key: name, value: choices) in (variants ?? const <String, dynamic>{}).entries) {
    final argument = arguments[name];
    if (argument is! _Value || choices is! Map) continue;
    final value = argument.value;
    final choice = value is String || value is bool ? choices['$value'] : null;
    if (choice is! Map) continue;
    for (final MapEntry(key: id, value: patch) in choice.entries) {
      if (patch is Map<String, dynamic>) (patches[id as String] ??= []).add(patch);
    }
  }
  return patches;
}

/// Writes the arguments of one instance into the nodes of its definition.
class _Binder {
  final Map<String, _Argument> arguments;
  final Map<String, List<Map<String, dynamic>>> patches;
  final Map<String, UidlNode> definitions;
  final CopyBudget budget;
  final Map<String, dynamic> scope;

  _Binder(this.arguments, this.patches, this.definitions, this.budget)
      : scope = {
          'param': {
            for (final MapEntry(:key, :value) in arguments.entries)
              if (value is _Value) key: value.value,
          },
        };

  UidlNode node(UidlNode node) {
    var props = node.props;
    var style = node.style;
    var args = node.args;
    var visibility = node.visibility;
    var themeRef = node.themeRef;
    for (final patch in patches[node.id] ?? const <Map<String, dynamic>>[]) {
      if (patch['props'] case final Map<String, dynamic> changed) props = {...props, ...changed};
      if (patch['style'] case final Map<String, dynamic> changed) style = {...?style, ...changed};
      if (patch['args'] case final Map<String, dynamic> changed) args = {...?args, ...changed};
      if (patch['visibility'] case final Map<String, dynamic> changed) visibility = UidlVisibility.fromJson(changed);
      if (patch['themeRef'] case final String changed) themeRef = changed;
    }
    final condition = visibility?.condition;
    return UidlNode(
      id: node.id,
      type: node.type,
      componentId: node.componentId,
      args: args == null ? null : _passedOn(args, node.componentId),
      props: _mapped(props, (_, value) => _read(value)),
      style: style,
      events: node.events == null ? null : _mapped(node.events!, (_, value) => _eventActions(value)),
      children: _nodes(node.children),
      emptiesChildren: node.emptiesChildren,
      slots: node.slots?.map((name, nodes) => MapEntry(name, _nodes(nodes))),
      visibility: condition == null ? visibility : UidlVisibility(condition: _expression(condition)),
      repeat: _repeat(node.repeat),
      themeRef: themeRef,
      testId: node.testId,
    );
  }

  List<UidlNode> _nodes(List<UidlNode> nodes) => nodes.isEmpty ? nodes : [for (final child in nodes) node(child)];

  /// [entries] with what [map] gives for each value. An entry that gets `null` is left out,
  /// unless it was `null` before.
  Map<String, dynamic> _mapped(Map<dynamic, dynamic> entries, Object? Function(String key, Object? value) map) {
    final mapped = <String, dynamic>{};
    entries.forEach((key, value) {
      final next = map('$key', value);
      if (next != null || value == null) mapped['$key'] = next;
    });
    return mapped;
  }

  /// What a reference to a parameter gives where a value is read, or `null` for nothing.
  Object? _given(String path) {
    final value = resolvePath(path, scope);
    if (value == null) return null;
    return _isWritten(path) && !_isResolvable(value) ? value : _literal(value);
  }

  /// Whether the document wrote the argument that [path] reads.
  bool _isWritten(String path) {
    final argument = arguments[path.split('.')[1]];
    return argument is _Value && argument.isWritten;
  }

  static Map<String, dynamic> _literal(Object? value) => <String, dynamic>{
        r'$expr': <String, dynamic>{'literal': value},
      };

  /// The actions a value gives when it is a reference to a parameter that holds actions.
  List<dynamic>? _actionsAt(Object? value) {
    final argument = arguments[_paramPathOf(value)?.substring('param.'.length)];
    if (argument is! _Actions) return null;
    budget._take(argument.size);
    return argument.actions;
  }

  /// A prop or an argument. One that reads a parameter without an argument is as if it was not
  /// written.
  Object? _read(Object? value) {
    final path = _paramPathOf(value);
    if (path != null) return _given(path);
    return _isResolvable(value) ? _value(value) : value;
  }

  /// The arguments that an instance inside the definition gives to the component it names.
  Map<String, dynamic> _passedOn(Map<String, dynamic> args, String? componentId) {
    final definition = definitions[componentId];
    final declared = definition is UidlDefinition ? definition.params : null;
    return _mapped(args, (name, value) {
      final parameter = declared?[name];
      if (parameter is! Map || parameter['type'] != 'action') return _read(value);
      final path = _paramPathOf(value);
      if (path != null) return _actionsAt(value) ?? _given(path);
      return (value is Map || value is List) && !_isResolvable(value) ? _actions(_actionList(value)) : null;
    });
  }

  /// The actions of an event. One whose actions are a parameter without an argument does nothing.
  Object? _eventActions(Object? value) {
    if (_paramPathOf(value) != null) return _actionsAt(value);
    return value is List ? _actions(value) : _action(value);
  }

  /// A list of actions, in which a parameter that holds actions stands for all of them.
  List<dynamic> _actions(List<dynamic> list, [int depth = 0]) => [
        for (final item in list)
          if (_paramPathOf(item) != null) ...?_actionsAt(item) else _action(item, depth),
      ];

  /// The keys under which an action holds one action that follows it. `onData` is of `subscribe`,
  /// which only this runtime has.
  static const _followUpKeys = {'then', 'else', 'onSuccess', 'onError', 'onData'};

  /// The actions that work out a `$bind` or an `$expr` however deep it is in one of their fields.
  static const _deepKinds = {'mutate', 'command', 'download'};

  /// The fields that an action hands on as they are, where data can do no more than be sent or
  /// shown.
  static const _plainFields = {
    'api': {'body'},
    'showSnackbar': {'message', 'duration'},
    'showDialog': {'title', 'content'},
    'confirm': {'title', 'message', 'confirmLabel', 'cancelLabel'},
  };

  /// The fields that this runtime also reads from a binding, and that data never decides
  /// (actions.md). A reference to a parameter stays there, and the action is refused.
  static const _writtenFields = {
    'api': {'url'},
    'query': {'target'},
  };

  Object? _action(Object? action, [int depth = 0]) {
    _checkDepth(depth);
    if (_paramPathOf(action) != null) return <String, dynamic>{'sequence': _actionsAt(action) ?? const <dynamic>[]};
    if (action is! Map) return action;
    return _mapped(action, (kind, config) {
      if (kind == 'sequence' && config is List) return _actions(config, depth + 1);
      if (config is! Map) return config;
      return _mapped(config, (key, value) => _field(kind, key, value, depth + 1));
    });
  }

  Object? _field(String kind, String key, Object? value, int depth) {
    if (_followUpKeys.contains(key)) return _action(value, depth);
    if (kind == 'if' && (key == 'condition' || key == 'test')) return _expression(value);
    final path = _paramPathOf(value);
    if (path == null) return _deepKinds.contains(kind) || _isResolvable(value) ? _value(value, depth) : value;
    if (_plainFields[kind]?.contains(key) ?? false) return resolvePath(path, scope);
    if ((_writtenFields[kind]?.contains(key) ?? false) && !_isWritten(path)) return value;
    // A field that gets nothing is as if it was not written, but `setState` always writes a value.
    return _given(path) ?? (kind == 'setState' && key == 'value' ? _literal(null) : null);
  }

  /// A value of an action, however deep a parameter is inside it, or a prop or argument that is
  /// an expression.
  Object? _value(Object? value, [int depth = 0]) {
    _checkDepth(depth);
    if (value is List) return [for (final item in value) _value(item, depth + 1)];
    if (value is! Map) return value;
    final path = _paramPathOf(value);
    if (path != null) return _given(path) ?? _literal(null);
    return _mapped(value, (key, entry) => key == r'$expr' ? _expression(entry) : _value(entry, depth + 1));
  }

  UidlRepeat? _repeat(UidlRepeat? repeat) {
    final path = _paramPathOf(repeat?.dataSource);
    if (repeat == null || path == null) return repeat;
    final rows = resolvePath(path, scope);
    return UidlRepeat(
      dataSource: switch (rows) {
        List() => rows,
        String() => DataSourceName(rows),
        _ => null,
      },
      asItem: repeat.asItem,
      indexKey: repeat.indexKey,
    );
  }

  /// An expression in which every read of a parameter is the value it gives. What is nested too
  /// deep to be evaluated stays as it is, and gives nothing.
  Object? _expression(Object? expr, [int depth = 0]) {
    if (depth > 2 * maxExpressionDepth + 2) return expr;
    if (expr is List) return [for (final operand in expr) _expression(operand, depth + 1)];
    if (expr is! Map || expr.containsKey('literal')) return expr;
    final path = expr.containsKey(r'$bind') ? expr[r'$bind'] : expr['path'];
    if (_isParamPath(path)) return <String, dynamic>{'literal': resolvePath(path as String, scope)};
    if (expr.containsKey('agg') && _isParamPath(expr['over'])) {
      return <String, dynamic>{'literal': ExpressionEvaluator.evaluate(expr, scope)};
    }
    return _mapped(expr, (_, operand) => _expression(operand, depth + 1));
  }
}
