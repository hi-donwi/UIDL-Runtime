import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

/// A grid whose rows are as high as their highest cell. The cells of a [GridView] all have the same
/// shape, whatever they hold.
class UidlGrid extends StatefulWidget {
  final int columns;

  /// The space between the columns, and between the rows.
  final double spacing;
  final EdgeInsets? padding;
  final List<Widget> children;

  const UidlGrid({super.key, this.columns = 2, this.spacing = 0, this.padding, required this.children});

  @override
  State<UidlGrid> createState() => _UidlGridState();
}

class _UidlGridState extends State<UidlGrid> {
  /// A key for each cell that goes with it to another row, so it keeps its state when the cells
  /// before it come and go.
  Map<Key, GlobalKey> _keys = {};

  List<Widget> _cells() {
    final before = _keys;
    _keys = {};
    return [
      for (final child in widget.children)
        switch (child.key) {
          final key? when !_keys.containsKey(key) =>
            KeyedSubtree(key: _keys[key] = before[key] ?? GlobalKey(), child: child),
          _ => child,
        },
    ];
  }

  @override
  Widget build(BuildContext context) {
    final UidlGrid(:columns, :spacing, :padding) = widget;
    final cells = _cells();
    // A list of rows, so that those out of sight are not built where the grid itself scrolls.
    return ListView.separated(
      shrinkWrap: true,
      padding: padding,
      itemCount: (cells.length / columns).ceil(),
      separatorBuilder: (context, index) => SizedBox(height: spacing),
      itemBuilder: (context, index) => _GridRow(
        columns: columns,
        spacing: spacing,
        children: cells.skip(index * columns).take(columns).toList(),
      ),
    );
  }
}

class _GridRow extends MultiChildRenderObjectWidget {
  final int columns;
  final double spacing;

  const _GridRow({required this.columns, required this.spacing, super.children});

  @override
  RenderObject createRenderObject(BuildContext context) =>
      _RenderGridRow(columns, spacing, Directionality.of(context));

  @override
  void updateRenderObject(BuildContext context, _RenderGridRow renderObject) =>
      renderObject.update(columns, spacing, Directionality.of(context));
}

class _CellParentData extends ContainerBoxParentData<RenderBox> {}

class _RenderGridRow extends RenderBox
    with
        ContainerRenderObjectMixin<RenderBox, _CellParentData>,
        RenderBoxContainerDefaultsMixin<RenderBox, _CellParentData> {
  _RenderGridRow(this._columns, this._spacing, this._direction);

  int _columns;
  double _spacing;
  TextDirection _direction;

  void update(int columns, double spacing, TextDirection direction) {
    if (columns == _columns && spacing == _spacing && direction == _direction) return;
    _columns = columns;
    _spacing = spacing;
    _direction = direction;
    markNeedsLayout();
  }

  @override
  void setupParentData(RenderBox child) {
    if (child.parentData is! _CellParentData) child.parentData = _CellParentData();
  }

  @override
  void performLayout() {
    final cells = getChildrenAsList();
    final width = math.max(0.0, (constraints.maxWidth - _spacing * (_columns - 1)) / _columns);
    final free = BoxConstraints.tightFor(width: width).copyWith(maxHeight: double.infinity);
    var height = 0.0;
    for (final cell in cells) {
      cell.layout(free, parentUsesSize: true);
      height = math.max(height, cell.size.height);
    }
    // A cell of one possible size would not tell the row when its contents grow, so it has a hair more.
    final filled = free.copyWith(minHeight: height, maxHeight: height + precisionErrorTolerance);
    for (final (index, cell) in cells.indexed) {
      if (cell.size.height < height) cell.layout(filled, parentUsesSize: true);
      final start = index * (width + _spacing);
      final left = _direction == TextDirection.ltr ? start : constraints.maxWidth - start - width;
      (cell.parentData! as _CellParentData).offset = Offset(left, 0);
    }
    size = constraints.constrain(Size(constraints.maxWidth, height));
  }

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) =>
      defaultHitTestChildren(result, position: position);

  @override
  void paint(PaintingContext context, Offset offset) => defaultPaint(context, offset);
}
