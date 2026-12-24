import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

/// A [Row] that keeps its children inside it. While they fit, it is a [Row]. When they do not, the
/// widest get less room, so that a long text goes on below instead of past the edge of the screen.
/// None becomes narrower than its longest word, unless they do not fit otherwise.
class UidlRow extends Row {
  const UidlRow({
    super.key,
    super.mainAxisAlignment,
    super.mainAxisSize,
    super.crossAxisAlignment,
    super.spacing,
    super.children,
  }) : super(textBaseline: TextBaseline.alphabetic);

  @override
  RenderFlex createRenderObject(BuildContext context) => _RenderUidlRow(
        mainAxisAlignment: mainAxisAlignment,
        mainAxisSize: mainAxisSize,
        crossAxisAlignment: crossAxisAlignment,
        textDirection: getEffectiveTextDirection(context),
        verticalDirection: verticalDirection,
        textBaseline: textBaseline,
        clipBehavior: clipBehavior,
        spacing: spacing,
      );

  /// Whether the widget of [context] is a child of a [UidlRow], with no other layout between.
  static bool isAround(BuildContext context) => _layoutAround(context) is UidlRow;
}

/// The widget that lays out that of [context].
Widget? _layoutAround(BuildContext context) {
  Widget? parent;
  context.visitAncestorElements((element) {
    if (element is RenderObjectElement) parent = element.widget;
    return parent == null;
  });
  return parent;
}

/// A [Column] that can hold a [Spacer] where its height is open, as in a page that scrolls. There is
/// no free space there, so the [Spacer] takes none.
class UidlColumn extends Column {
  const UidlColumn({
    super.key,
    super.mainAxisAlignment,
    super.crossAxisAlignment,
    super.spacing,
    super.children,
  });

  @override
  RenderFlex createRenderObject(BuildContext context) => _RenderUidlColumn(
        mainAxisAlignment: mainAxisAlignment,
        mainAxisSize: mainAxisSize,
        crossAxisAlignment: crossAxisAlignment,
        textDirection: getEffectiveTextDirection(context),
        verticalDirection: verticalDirection,
        textBaseline: textBaseline,
        clipBehavior: clipBehavior,
        spacing: spacing,
      );
}

abstract class _RenderUidlFlex extends RenderFlex {
  _RenderUidlFlex({
    super.direction,
    super.mainAxisAlignment,
    super.mainAxisSize,
    super.crossAxisAlignment,
    super.textDirection,
    super.verticalDirection,
    super.textBaseline,
    super.clipBehavior,
    super.spacing,
  });

  static bool _isFlexible(RenderBox child) => ((child.parentData! as FlexParentData).flex ?? 0) > 0;

  /// The children that share the free space, each without a share. A [RenderFlex] fails where there
  /// is no end to that space.
  Map<RenderBox, int> get _withoutShare => {for (final child in getChildrenAsList().where(_isFlexible)) child: 0};

  /// Runs [layout] while the children in [flexes] have these instead of their own.
  T _sharing<T>(Map<RenderBox, int> flexes, T Function() layout) {
    final given = <FlexParentData, (int?, FlexFit?)>{};
    try {
      for (final MapEntry(key: child, value: flex) in flexes.entries) {
        final data = child.parentData! as FlexParentData;
        given[data] = (data.flex, data.fit);
        data
          ..flex = flex
          ..fit = data.fit ?? FlexFit.loose;
      }
      return layout();
    } finally {
      for (final MapEntry(key: data, value: (flex, fit)) in given.entries) {
        data
          ..flex = flex
          ..fit = fit;
      }
    }
  }
}

class _RenderUidlColumn extends _RenderUidlFlex {
  _RenderUidlColumn({
    super.mainAxisAlignment,
    super.mainAxisSize,
    super.crossAxisAlignment,
    super.textDirection,
    super.verticalDirection,
    super.textBaseline,
    super.clipBehavior,
    super.spacing,
  }) : super(direction: Axis.vertical);

  Map<RenderBox, int> _flexes(BoxConstraints constraints) => constraints.hasBoundedHeight ? const {} : _withoutShare;

  @override
  void performLayout() => _sharing(_flexes(constraints), super.performLayout);

  @override
  Size computeDryLayout(covariant BoxConstraints constraints) =>
      _sharing(_flexes(constraints), () => super.computeDryLayout(constraints));

  @override
  double? computeDryBaseline(BoxConstraints constraints, TextBaseline baseline) =>
      _sharing(_flexes(constraints), () => super.computeDryBaseline(constraints, baseline));
}

class _RenderUidlRow extends _RenderUidlFlex {
  _RenderUidlRow({
    super.mainAxisAlignment,
    super.mainAxisSize,
    super.crossAxisAlignment,
    super.textDirection,
    super.verticalDirection,
    super.textBaseline,
    super.clipBehavior,
    super.spacing,
  });

  /// A row whose children do not fit lays them out twice, and so does each such row inside it. Rows
  /// deeper than this leave theirs as they are, or a small document could keep the app busy for
  /// minutes.
  static const _deepest = 6;
  static int _depth = 0;

  @override
  void performLayout() => _fitting(constraints, ChildLayoutHelper.layoutChild, super.performLayout);

  @override
  Size computeDryLayout(covariant BoxConstraints constraints) =>
      _fitting(constraints, ChildLayoutHelper.dryLayoutChild, () => super.computeDryLayout(constraints));

  @override
  double? computeDryBaseline(BoxConstraints constraints, TextBaseline baseline) => _fitting(
        constraints,
        ChildLayoutHelper.dryLayoutChild,
        () => super.computeDryBaseline(constraints, baseline),
      );

  /// Runs [layout] while each child that has to give way has its share of the row as its flex.
  T _fitting<T>(BoxConstraints constraints, ChildLayouter layoutChild, T Function() layout) {
    // Without a width there is nothing to fit, so that row lays its children out once.
    final deeper = constraints.hasBoundedWidth ? 1 : 0;
    _depth += deeper;
    try {
      return _sharing(_flexes(constraints, layoutChild), layout);
    } finally {
      _depth -= deeper;
    }
  }

  /// The flex of each child that needs another than its own.
  Map<RenderBox, int> _flexes(BoxConstraints constraints, ChildLayouter layoutChild) {
    // Without a width to share, as in a row inside a row, a child that would fill it has its own.
    if (!constraints.hasBoundedWidth) return _withoutShare;
    if (_depth > _deepest) return const {};
    final children = getChildrenAsList();

    // As a RenderFlex lays out a child without a flex.
    final free = crossAxisAlignment == CrossAxisAlignment.stretch
        ? BoxConstraints.tightFor(height: constraints.maxHeight)
        : BoxConstraints(maxHeight: constraints.maxHeight);
    final widths = {
      for (final child in children)
        if (!_RenderUidlFlex._isFlexible(child)) child: layoutChild(child, free).width,
    };
    final room = math.max(0.0, constraints.maxWidth - spacing * (children.length - 1));
    if (widths.values.sum <= room + precisionErrorTolerance) return const {};

    var least = {
      for (final child in children) child: math.min(_leastWidth(child), widths[child] ?? double.infinity),
    };
    for (final child in children.where(_RenderUidlFlex._isFlexible)) {
      widths[child] = least[child]!;
    }
    // Where even the longest words do not fit, those give way in the same manner.
    var most = widths;
    if (least.values.sum > room) {
      most = least;
      least = {for (final child in children) child: 0};
    }

    // The widest that a child may be, for all to fit.
    Iterable<double> within(double limit) =>
        children.map((child) => math.max(least[child]!, math.min(most[child]!, limit)));
    var low = 0.0;
    var high = most.values.reduce(math.max);
    for (var i = 0; i < 40; i++) {
      final middle = (low + high) / 2;
      if (within(middle).sum <= room) {
        low = middle;
      } else {
        high = middle;
      }
    }

    return {
      for (final (index, width) in within(low).indexed)
        if (width < widths[children[index]]! || _RenderUidlFlex._isFlexible(children[index]))
          // A flex is a whole number, so it counts parts of a pixel.
          children[index]: math.max(1, (width * 1024).round()),
    };
  }

  /// The width of the longest word in [child]. A child that cannot tell, as that of a
  /// [LayoutBuilder], has none: in release mode it says so, in debug mode it throws.
  static double _leastWidth(RenderBox child) {
    try {
      return child.getMinIntrinsicWidth(double.infinity);
    } on FlutterError {
      return 0;
    }
  }
}

extension on Iterable<double> {
  double get sum => fold(0, (sum, each) => sum + each);
}

/// Gives [child] the width [maxWidth] where its parent leaves it open, as a row does. A text field,
/// a list and a chart have no width of their own, and fail without one.
class UidlOwnWidth extends LimitedBox {
  const UidlOwnWidth({super.key, required super.maxWidth, super.child});

  @override
  RenderLimitedBox createRenderObject(BuildContext context) => _RenderUidlOwnWidth(maxWidth: maxWidth);
}

class _RenderUidlOwnWidth extends RenderLimitedBox {
  _RenderUidlOwnWidth({super.maxWidth});

  @override
  double computeMinIntrinsicWidth(double height) => 0;

  @override
  double computeMaxIntrinsicWidth(double height) => maxWidth;
}

/// Gives [child] all the width there is, as a block of a page has. In a row, a [Wrap] or a column
/// that does not start at its left edge it has its own, as there in the reference renderer.
class UidlFullWidth extends StatelessWidget {
  final Widget child;

  const UidlFullWidth({super.key, required this.child});

  @override
  Widget build(BuildContext context) => switch (_layoutAround(context)) {
        UidlRow() || Wrap() => child,
        UidlColumn(:final crossAxisAlignment) when crossAxisAlignment != CrossAxisAlignment.start => child,
        _ => _FullWidth(child: child),
      };
}

class _FullWidth extends SingleChildRenderObjectWidget {
  const _FullWidth({super.child});

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderFullWidth();
}

class _RenderFullWidth extends RenderProxyBox {
  /// Without a limit there is no width to fill.
  static BoxConstraints _filled(BoxConstraints constraints) =>
      constraints.hasBoundedWidth ? constraints.tighten(width: constraints.maxWidth) : constraints;

  @override
  void performLayout() {
    child!.layout(_filled(constraints), parentUsesSize: true);
    size = child!.size;
  }

  @override
  Size computeDryLayout(BoxConstraints constraints) => child!.getDryLayout(_filled(constraints));

  @override
  double? computeDryBaseline(BoxConstraints constraints, TextBaseline baseline) =>
      child!.getDryBaseline(_filled(constraints), baseline);
}

/// Keeps [child] on one line in a [UidlRow] as long as other children can give way.
class UidlOneLine extends SingleChildRenderObjectWidget {
  const UidlOneLine({super.key, super.child});

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderUidlOneLine();
}

class _RenderUidlOneLine extends RenderProxyBox {
  @override
  double computeMinIntrinsicWidth(double height) => computeMaxIntrinsicWidth(height);
}
