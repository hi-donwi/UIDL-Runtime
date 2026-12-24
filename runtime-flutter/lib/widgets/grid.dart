import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

import '../theme/grid_columns.dart';

/// A grid whose rows are as high as their highest cell. The cells of a [GridView] all have the same
/// shape, whatever they hold.
class UidlGrid extends StatefulWidget {
  final UidlGridColumns columns;

  /// The space between the columns, and between the rows.
  final double spacing;
  final EdgeInsets? padding;
  final List<Widget> children;

  const UidlGrid({
    super.key,
    this.columns = UidlGridColumns.two,
    this.spacing = 0,
    this.padding,
    required this.children,
  });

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
    (double, Widget)? shown;
    return LayoutBuilder(builder: (context, constraints) {
      final width = math.max(0.0, constraints.maxWidth - (padding?.horizontal ?? 0));
      // Only another width asks for other rows. A grid in a cell of another one is laid out more often.
      if (shown case (final at, final rows) when at == width) return rows;

      final widths = columns.widths(width, spacing, cells.length);
      // A list of rows, so that those out of sight are not built where the grid itself scrolls.
      final rows = ListView.separated(
        shrinkWrap: true,
        padding: padding,
        itemCount: (cells.length / widths.length).ceil(),
        separatorBuilder: (context, index) => SizedBox(height: spacing),
        itemBuilder: (context, index) => _GridRow(
          widths: widths,
          spacing: spacing,
          children: cells.skip(index * widths.length).take(widths.length).toList(),
        ),
      );
      shown = (width, rows);
      return rows;
    });
  }
}

class _GridRow extends MultiChildRenderObjectWidget {
  final List<double> widths;
  final double spacing;

  const _GridRow({required this.widths, required this.spacing, super.children});

  @override
  RenderObject createRenderObject(BuildContext context) =>
      _RenderGridRow(widths, spacing, Directionality.of(context));

  @override
  void updateRenderObject(BuildContext context, _RenderGridRow renderObject) =>
      renderObject.update(widths, spacing, Directionality.of(context));
}

class _CellParentData extends ContainerBoxParentData<RenderBox> {}

class _RenderGridRow extends RenderBox
    with
        ContainerRenderObjectMixin<RenderBox, _CellParentData>,
        RenderBoxContainerDefaultsMixin<RenderBox, _CellParentData> {
  _RenderGridRow(this._widths, this._spacing, this._direction);

  List<double> _widths;
  double _spacing;
  TextDirection _direction;

  void update(List<double> widths, double spacing, TextDirection direction) {
    if (listEquals(widths, _widths) && spacing == _spacing && direction == _direction) return;
    _widths = widths;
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
    BoxConstraints free(int index) => BoxConstraints.tightFor(width: _widths[index]);
    var height = 0.0;
    for (final (index, cell) in cells.indexed) {
      cell.layout(free(index), parentUsesSize: true);
      height = math.max(height, cell.size.height);
    }
    var start = 0.0;
    for (final (index, cell) in cells.indexed) {
      // A cell of one possible size would not tell the row when its contents grow, so it has a hair more.
      if (cell.size.height < height) {
        final filled = free(index).copyWith(minHeight: height, maxHeight: height + precisionErrorTolerance);
        cell.layout(filled, parentUsesSize: true);
      }
      final left = _direction == TextDirection.ltr ? start : constraints.maxWidth - start - _widths[index];
      (cell.parentData! as _CellParentData).offset = Offset(left, 0);
      start += _widths[index] + _spacing;
    }
    size = constraints.constrain(Size(constraints.maxWidth, height));
  }

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) =>
      defaultHitTestChildren(result, position: position);

  @override
  void paint(PaintingContext context, Offset offset) => defaultPaint(context, offset);
}
