import 'package:meta/meta.dart';
import '../spec/errors.dart';

@immutable
class UidlVisibility {
  final dynamic condition;

  const UidlVisibility({this.condition});

  factory UidlVisibility.fromJson(Map<String, dynamic> json) {
    return UidlVisibility(
      condition: json['condition'],
    );
  }
}

/// One node for each row of [dataSource]: the name of a data source, or the rows themselves. The
/// node and those inside it read the row as `local.<asItem>` and its place as `local.index`.
///
/// A document names the row with `itemName`. [asItem] is also read from `as`, and a second name
/// for the place ([indexKey]) from `index`, the names earlier versions of this runtime used.
@immutable
class UidlRepeat {
  final dynamic dataSource;
  final String asItem;
  final String? indexKey;

  const UidlRepeat({
    required this.dataSource,
    this.asItem = 'item',
    this.indexKey,
  });

  factory UidlRepeat.fromJson(Map<String, dynamic> json) {
    return UidlRepeat(
      dataSource: json['dataSource'],
      asItem: (json['itemName'] ?? json['as']) as String? ?? 'item',
      indexKey: json['index'] as String?,
    );
  }
}

@immutable
class UidlNode {
  final String id;
  final String type;
  final String? componentId;

  /// What an instance gives for the parameters of its definition (ADR-0029).
  final Map<String, dynamic>? args;
  final Map<String, dynamic> props;
  final Map<String, dynamic>? style;
  final Map<String, dynamic>? events;
  final List<UidlNode> children;

  /// Whether an instance that has no [children] shows none, in place of those of its definition.
  final bool emptiesChildren;
  final Map<String, List<UidlNode>>? slots;
  final UidlVisibility? visibility;
  final UidlRepeat? repeat;
  final String? themeRef;
  final String? testId;

  const UidlNode({
    required this.id,
    required this.type,
    this.componentId,
    this.args,
    this.props = const {},
    this.style,
    this.events,
    this.children = const [],
    this.emptiesChildren = false,
    this.slots,
    this.visibility,
    this.repeat,
    this.themeRef,
    this.testId,
  });

  factory UidlNode.fromJson(Map<String, dynamic> json) {
    final rawChildren = json['children'];
    final List<UidlNode> parsedChildren = [];
    if (rawChildren is List) {
      for (final child in rawChildren) {
        if (child is Map<String, dynamic>) {
          parsedChildren.add(UidlNode.fromJson(child));
        }
      }
    }

    Map<String, List<UidlNode>>? parsedSlots;
    final rawSlots = json['slots'];
    if (rawSlots is Map<String, dynamic>) {
      parsedSlots = {};
      for (final entry in rawSlots.entries) {
        if (entry.value is List) {
          parsedSlots[entry.key] = (entry.value as List)
              .whereType<Map<String, dynamic>>()
              .map(UidlNode.fromJson)
              .toList();
        }
      }
    }

    final id = json['id'] as String?;
    final type = json['type'] as String?;
    final componentId = json['componentId'] as String?;

    if (id == null || (type == null && componentId == null)) {
      throw UidlException(
        code: UidlErrorCodes.invalidDocument,
        message: 'A UIDL node must have an "id" and either "type" or "componentId"',
      );
    }

    return UidlNode(
      id: id,
      type: type ?? 'Container',
      componentId: componentId,
      args: json['args'] is Map<String, dynamic>
          ? Map<String, dynamic>.from(json['args'] as Map)
          : null,
      props: json['props'] is Map<String, dynamic>
          ? Map<String, dynamic>.from(json['props'] as Map)
          : const {},
      style: json['style'] is Map<String, dynamic>
          ? Map<String, dynamic>.from(json['style'] as Map)
          : null,
      events: json['events'] is Map<String, dynamic>
          ? Map<String, dynamic>.from(json['events'] as Map)
          : null,
      children: parsedChildren,
      emptiesChildren: rawChildren is List && parsedChildren.isEmpty,
      slots: parsedSlots,
      visibility: json['visibility'] is Map<String, dynamic>
          ? UidlVisibility.fromJson(json['visibility'] as Map<String, dynamic>)
          : null,
      repeat: json['repeat'] is Map<String, dynamic>
          ? UidlRepeat.fromJson(json['repeat'] as Map<String, dynamic>)
          : null,
      themeRef: json['themeRef'] as String?,
      testId: json['testId'] as String?,
    );
  }
}

/// A node that instances name with their `componentId`, with the parameters it declares and what
/// its variants change (ADR-0029).
@immutable
class UidlDefinition extends UidlNode {
  /// Each parameter by its name, or `null` for a definition that takes none.
  final Map<String, dynamic>? params;

  /// By the name of a parameter, a value of it and the id of a node: what that node has instead.
  final Map<String, dynamic>? variants;

  const UidlDefinition({
    required super.id,
    required super.type,
    super.componentId,
    super.args,
    super.props,
    super.style,
    super.events,
    super.children,
    super.emptiesChildren,
    super.slots,
    super.visibility,
    super.repeat,
    super.themeRef,
    super.testId,
    this.params,
    this.variants,
  });

  factory UidlDefinition.fromJson(Map<String, dynamic> json) {
    final node = UidlNode.fromJson(json);
    final params = json['params'];
    final variants = json['variants'];
    return UidlDefinition(
      id: node.id,
      type: node.type,
      componentId: node.componentId,
      args: node.args,
      props: node.props,
      style: node.style,
      events: node.events,
      children: node.children,
      emptiesChildren: node.emptiesChildren,
      slots: node.slots,
      visibility: node.visibility,
      repeat: node.repeat,
      themeRef: node.themeRef,
      testId: node.testId,
      params: params is Map<String, dynamic> ? params : null,
      variants: variants is Map<String, dynamic> ? variants : null,
    );
  }
}
