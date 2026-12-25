import '../binding/binding_resolver.dart';
import '../data/data_source.dart';
import '../evaluator/expression_evaluator.dart';
import '../model/document.dart';
import '../model/node.dart';
import '../spec/constants.dart';
import '../spec/errors.dart';
import 'component_params.dart';

/// One node as a document shows it now: its definition is expanded, its bindings are resolved
/// and what is hidden is gone. Every runtime shows the same nodes (ADR-0027 and
/// `conformance/cases/render`).
class RenderedNode {
  /// The node with what its definition adds. Its id is the one of this item or instance.
  final UidlNode node;

  /// The props with a value for each binding and expression.
  final Map<String, dynamic> props;

  /// The nodes inside: the children, then the content of the slots.
  final List<RenderedNode> children;

  /// The id of the repeated node this is one item of.
  final String? repeatId;

  /// Why the node cannot be shown, for one that names a definition it cannot use.
  final String? problem;

  const RenderedNode({
    required this.node,
    this.props = const {},
    this.children = const [],
    this.repeatId,
    this.problem,
  });
}

/// The nodes [document] shows for [scope]: its root, none when that is hidden, or one for each
/// row when the root is repeated.
///
/// Throws a [UidlException] with the code `RENDER` for a document that shows more than
/// [maxNodes] nodes. A node that a condition hides counts too, and so does each item of a
/// repeat.
List<RenderedNode> renderNodes(
  UidlDocument document,
  Map<String, dynamic> scope, {
  int maxNodes = maxRenderedNodeCount,
}) {
  final pass = _Pass(document.components, maxNodes);
  return pass.render(document.root, scope, null, 1).toList();
}

/// Inside the content of the definition [name]. The nodes in [given] came with the instance:
/// they were written where the instance is, so they may use the definition again.
class _Place {
  final String name;
  final _Place? outer;
  final Set<UidlNode> given;

  _Place(this.name, this.outer, UidlNode instance)
      : given = Set.identity()
          ..addAll(instance.children)
          ..addAll(instance.slots?.values.expand((nodes) => nodes) ?? const []);

  bool isInside(String definition) => name == definition || (outer?.isInside(definition) ?? false);
}

class _Pass {
  final Map<String, UidlNode> definitions;
  final int maxNodes;
  final _budget = CopyBudget();
  int _visited = 0;

  _Pass(this.definitions, this.maxNodes);

  void _visit(int depth) {
    _visited += 1;
    final String problem;
    if (depth > maxRenderedNodeDepth) {
      problem = 'The rendered nodes are nested deeper than $maxRenderedNodeDepth levels.';
    } else if (_visited > maxNodes) {
      problem = 'The document renders more than $maxNodes nodes, the limit of the host.';
    } else {
      return;
    }
    throw UidlException(code: UidlErrorCodes.render, message: problem);
  }

  /// The node [instance] stands for, with the arguments it gives in [scope].
  UidlNode _instantiate(UidlNode instance, UidlNode definition, Map<String, dynamic> scope) {
    final content = definition is UidlDefinition
        ? contentFor(definition, instance, scope, definitions, _budget)
        : definition;
    return _merge(instance, content);
  }

  List<RenderedNode> render(UidlNode written, Map<String, dynamic> scope, _Place? below, int depth) {
    _visit(depth);
    var node = written;
    var place = below != null && below.given.contains(written) ? below.outer : below;

    UidlNode? definition;
    final component = written.componentId;
    if (component != null && component.isNotEmpty) {
      if (place?.isInside(component) ?? false) {
        return [RenderedNode(node: written, problem: 'The definition "$component" contains itself')];
      }
      definition = definitions[component];
      if (definition == null) {
        return [RenderedNode(node: written, problem: 'Unknown definition: $component')];
      }
      node = _instantiate(written, definition, scope);
      place = _Place(component, place, written);
    }
    if (!_isVisible(node, scope)) return const [];

    final repeat = node.repeat;
    final source = repeat?.dataSource;
    final rows = source is DataSourceName
        ? source.rowsIn(scope)
        : DataSourceRunner.resolveDataSourceRows(source, scope);
    if (repeat == null || rows is! List) return [_shown(node, scope, place, depth)];

    // The arguments of an instance that is itself repeated can read the row it is shown for.
    final perItem = written.repeat != null && definition is UidlDefinition && definition.params != null ? definition : null;

    final items = <RenderedNode>[];
    for (var index = 0; index < rows.length; index++) {
      if (index > 0) _visit(depth);
      final itemScope = _scopeOf(repeat, rows[index], index, scope);
      if (perItem != null) node = _instantiate(written, perItem, itemScope);
      if (!_isVisible(node, itemScope)) continue;
      items.add(_shown(
        _with(node, id: '${node.id}-repeat-$index', isItem: true),
        itemScope,
        place,
        depth,
        repeatId: node.id,
        row: MapEntry(repeat.asItem, rows[index]),
      ));
    }
    return items;
  }

  RenderedNode _shown(
    UidlNode node,
    Map<String, dynamic> scope,
    _Place? place,
    int depth, {
    String? repeatId,
    MapEntry<String, dynamic>? row,
  }) {
    final props = {
      for (final MapEntry(:key, :value) in node.props.entries)
        if (key != row?.key) key: resolveValue(value, scope),
    };
    // A row is data: what looks like a binding in it is not resolved.
    if (row != null) props[row.key] = row.value;

    // A widget that names a data source receives its rows.
    final source = props['dataSource'];
    final data = scope['data'];
    if (source is String && props['rows'] == null && data is Map && data[source] is List) {
      props['rows'] = data[source];
    }

    final children = <RenderedNode>[];
    for (final child in node.children) {
      children.addAll(render(child, scope, place, depth + 1));
    }
    for (final child in node.slots?.values.expand((nodes) => nodes) ?? const <UidlNode>[]) {
      children.addAll(render(child, scope, place, depth + 1));
    }
    return RenderedNode(node: node, props: props, children: children, repeatId: repeatId);
  }
}

bool _isVisible(UidlNode node, Map<String, dynamic> scope) {
  final condition = node.visibility?.condition;
  return condition == null || ExpressionEvaluator.evaluateCondition(condition, scope);
}

/// The scope of one row of a repeat: a `local` layer over the one around it. The names are also
/// put beside the scopes, where earlier versions of this runtime had them (`item.name`).
Map<String, dynamic> _scopeOf(UidlRepeat repeat, dynamic row, int index, Map<String, dynamic> scope) {
  final names = <String, dynamic>{
    ?repeat.indexKey: index,
    repeat.asItem: row,
  };
  final outer = scope['local'];
  return {
    ...scope,
    for (final MapEntry(:key, :value) in names.entries)
      if (!renderScopePrefixes.contains(key)) key: value,
    'local': {if (outer is Map) ...outer, ...names, 'index': index},
  };
}

/// The node an [instance] of [definition] stands for. What the instance says wins, and it
/// replaces the children and each slot as a whole. The nodes that come from the definition take
/// the id of the instance in front of their own, so two instances share no id.
UidlNode _merge(UidlNode instance, UidlNode definition) {
  final own = instance.children.isNotEmpty || instance.emptiesChildren;
  final slots = {
    ...?_named(definition.slots, instance.id),
    ...?instance.slots,
  };
  return UidlNode(
    id: instance.id,
    type: definition.type,
    props: {...definition.props, ...instance.props},
    style: _merged(definition.style, instance.style),
    events: _merged(definition.events, instance.events),
    children: own ? instance.children : _namedAll(definition.children, instance.id),
    slots: slots.isEmpty ? null : slots,
    visibility: instance.visibility ?? definition.visibility,
    repeat: instance.repeat ?? definition.repeat,
    themeRef: instance.themeRef ?? definition.themeRef,
    testId: instance.testId ?? definition.testId,
  );
}

Map<String, dynamic>? _merged(Map<String, dynamic>? under, Map<String, dynamic>? over) {
  return under == null ? over : {...under, ...?over};
}

Map<String, List<UidlNode>>? _named(Map<String, List<UidlNode>>? slots, String prefix) {
  return slots?.map((name, nodes) => MapEntry(name, _namedAll(nodes, prefix)));
}

List<UidlNode> _namedAll(List<UidlNode> nodes, String prefix) => [
      for (final node in nodes)
        _with(
          node,
          id: '${prefix}__${node.id}',
          children: _namedAll(node.children, prefix),
          slots: _named(node.slots, prefix),
        ),
    ];

/// [node] with another [id], and with other nodes inside it where they are given. An item of a
/// repeat does not repeat itself.
UidlNode _with(
  UidlNode node, {
  required String id,
  bool isItem = false,
  List<UidlNode>? children,
  Map<String, List<UidlNode>>? slots,
}) {
  return UidlNode(
    id: id,
    type: node.type,
    componentId: node.componentId,
    args: node.args,
    props: node.props,
    style: node.style,
    events: node.events,
    children: children ?? node.children,
    emptiesChildren: node.emptiesChildren,
    slots: slots ?? node.slots,
    visibility: node.visibility,
    repeat: isItem ? null : node.repeat,
    themeRef: node.themeRef,
    testId: node.testId,
  );
}
