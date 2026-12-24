import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'flex.dart';

List<Map<dynamic, dynamic>> mapsOf(dynamic value) {
  if (value is List) {
    return value.whereType<Map>().toList();
  }
  return const [];
}

Widget buildDataTable({
  required String id,
  required Map<String, dynamic> props,
}) {
  return UidlDataTable(key: ValueKey(id), props: props);
}

/// The rows of a table, one page at a time: a table of any length costs what one page does.
///
/// `pageSizes` lists the sizes to choose from, the first one to start with, and `-1` for every
/// row. `paginate: false` shows every row and no controls. The controls appear once the rows
/// fill the first size.
class UidlDataTable extends StatefulWidget {
  final Map<String, dynamic> props;

  const UidlDataTable({super.key, required this.props});

  @override
  State<UidlDataTable> createState() => _UidlDataTableState();
}

class _UidlDataTableState extends State<UidlDataTable> {
  static const _allRows = -1;
  static const _defaultSizes = [50, 100, 500, _allRows];

  int? _chosenSize;
  int _page = 0;

  List<int> get _sizes {
    final given = widget.props['pageSizes'];
    if (given is! List) return _defaultSizes;
    final sizes = [
      for (final size in given)
        if (size is num && (size >= 1 || size == _allRows)) size.toInt(),
    ];
    return sizes.isEmpty ? _defaultSizes : sizes;
  }

  @override
  Widget build(BuildContext context) {
    final columns = mapsOf(widget.props['columns']);
    final rows = mapsOf(widget.props['rows']);
    if (columns.isEmpty || rows.isEmpty) {
      final message = Text(
        widget.props['emptyMessage']?.toString() ?? (columns.isEmpty ? '' : 'No entries found'),
      );
      if (columns.isEmpty) return message;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [_table(columns, const []), Padding(padding: const EdgeInsets.all(16), child: message)],
      );
    }

    final sizes = _sizes;
    final size = _chosenSize ?? sizes.first;
    final paginate = widget.props['paginate'] != false && size != _allRows;
    final count = paginate ? size : rows.length;
    final pages = (rows.length / count).ceil();
    // The rows may have become fewer since the page was chosen.
    final page = math.min(_page, pages - 1);
    final start = page * count;
    final end = math.min(start + count, rows.length);
    final hasControls = widget.props['paginate'] != false && rows.length >= sizes.first && sizes.first != _allRows;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        // Scrolls where the height is limited, so the controls stay in sight.
        Flexible(
          child: SingleChildScrollView(
            primary: false,
            child: _table(columns, rows.sublist(start, end)),
          ),
        ),
        if (hasControls) _controls(context, sizes, size, rows.length, page, pages, start, end),
      ],
    );
  }

  Widget _table(List<Map<dynamic, dynamic>> columns, List<Map<dynamic, dynamic>> rows) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: DataTable(
        columns: [
          for (final column in columns)
            DataColumn(
              label: Text(
                column['label']?.toString() ?? column['key']?.toString() ?? '',
              ),
            ),
        ],
        rows: [
          for (final row in rows)
            DataRow(
              cells: [
                for (final column in columns) DataCell(Text('${row[column['key']] ?? ''}')),
              ],
            ),
        ],
      ),
    );
  }

  Widget _controls(
    BuildContext context,
    List<int> sizes,
    int size,
    int total,
    int page,
    int pages,
    int start,
    int end,
  ) {
    final words = MaterialLocalizations.of(context);
    return Wrap(
      crossAxisAlignment: WrapCrossAlignment.center,
      spacing: 8,
      children: [
        for (final choice in sizes)
          if (total >= (choice == _allRows ? sizes.first : choice))
            TextButton(
              onPressed: choice == size
                  ? null
                  : () => setState(() {
                        _chosenSize = choice;
                        _page = 0;
                      }),
              child: Text(choice == _allRows ? 'All' : '$choice'),
            ),
        Text('${start + 1} - $end'),
        IconButton(
          icon: const Icon(Icons.chevron_left),
          tooltip: words.previousPageTooltip,
          onPressed: page > 0 ? () => setState(() => _page = page - 1) : null,
        ),
        Text('${page + 1} / $pages'),
        IconButton(
          icon: const Icon(Icons.chevron_right),
          tooltip: words.nextPageTooltip,
          onPressed: page < pages - 1 ? () => setState(() => _page = page + 1) : null,
        ),
      ],
    );
  }
}

Widget buildChart({
  required String id,
  required Map<String, dynamic> props,
}) {
  final xKey = props['xKey']?.toString() ?? 'x';
  final yKey = props['yKey']?.toString() ?? 'y';
  final rows = mapsOf(props['rows']);
  final labels = rows.map((row) => row[xKey]?.toString() ?? '').toList();
  final values = rows.map((row) {
    final raw = row[yKey];
    return raw is num ? raw.toDouble() : 0.0;
  }).toList();
  final title = props['title']?.toString();
  final height = (props['height'] is num) ? (props['height'] as num).toDouble() : 120.0;

  return Column(
    key: ValueKey(id),
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      if (title != null && title.isNotEmpty) Text(title),
      SizedBox(
        height: height,
        child: CustomPaint(
          painter: _BarPainter(values),
          child: const SizedBox.expand(),
        ),
      ),
      Row(
        children: [
          for (final label in labels)
            Expanded(child: Text(label, textAlign: TextAlign.center)),
        ],
      ),
    ],
  );
}

Widget buildCodeMark({
  required String id,
  required String kind,
  required Map<String, dynamic> props,
}) {
  final value = props['value']?.toString() ?? '';
  return Column(
    key: ValueKey(id),
    children: [
      SizedBox(
        width: 96,
        height: kind == 'Barcode' ? 40 : 96,
        child: CustomPaint(painter: _CodePainter(kind, value)),
      ),
      if (value.isNotEmpty) Text(value),
    ],
  );
}

Widget buildDialog({
  required String id,
  required Map<String, dynamic> props,
  required List<Widget> children,
}) {
  if (props['open'] == false) {
    return const SizedBox.shrink();
  }
  final title = props['title']?.toString() ?? '';
  final content = props['content'];
  return AlertDialog(
    key: ValueKey(id),
    title: title.isEmpty ? null : Text(title),
    content: children.isNotEmpty
        ? (children.length == 1 ? children.first : UidlColumn(children: children))
        : Text(content?.toString() ?? ''),
  );
}

Widget buildKanban({
  required String id,
  required Map<String, dynamic> props,
}) {
  final columns = mapsOf(props['columns']);
  final rows = mapsOf(props['rows']);
  final title = props['title']?.toString();
  return Column(
    key: ValueKey(id),
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      if (title != null && title.isNotEmpty) Text(title),
      Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final column in columns)
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(column['title']?.toString() ?? column['id']?.toString() ?? ''),
                  for (final row in rows.where((card) => card['columnId'] == column['id']))
                    Text(row['title']?.toString() ?? row['label']?.toString() ?? ''),
                ],
              ),
            ),
        ],
      ),
    ],
  );
}

Widget buildTreeView({
  required String id,
  required Map<String, dynamic> props,
}) {
  final items = mapsOf(props['items']).isNotEmpty ? mapsOf(props['items']) : mapsOf(props['rows']);
  final title = props['title']?.toString();
  List<Widget> walk(List<Map<dynamic, dynamic>> nodes, int level) {
    final out = <Widget>[];
    for (final node in nodes) {
      final label = node['title']?.toString() ?? node['label']?.toString() ?? node['id']?.toString() ?? '';
      out.add(Padding(
        padding: EdgeInsets.only(left: 16.0 * level),
        child: Text(label),
      ));
      final children = mapsOf(node['children']);
      if (children.isNotEmpty) {
        out.addAll(walk(children, level + 1));
      }
    }
    return out;
  }

  return Column(
    key: ValueKey(id),
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      if (title != null && title.isNotEmpty) Text(title),
      ...walk(items, 0),
    ],
  );
}

Widget buildDrawer({
  required String id,
  required Map<String, dynamic> props,
  required List<Widget> children,
}) {
  final title = props['title']?.toString() ?? 'Drawer';
  return Material(
    key: ValueKey(id),
    elevation: 2,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(title),
        if (children.isEmpty)
          const SizedBox.shrink()
        else if (children.length == 1)
          children.first
        else
          UidlColumn(children: children),
      ],
    ),
  );
}

class _BarPainter extends CustomPainter {
  _BarPainter(this.values);

  final List<double> values;

  @override
  void paint(Canvas canvas, Size size) {
    if (values.isEmpty) return;
    final max = values.reduce((a, b) => a > b ? a : b);
    if (max <= 0) return;
    final paint = Paint()..color = const Color(0xFF2563EB);
    final barWidth = size.width / (values.length * 2);
    for (var i = 0; i < values.length; i++) {
      final h = (values[i] / max) * size.height;
      final x = barWidth + i * barWidth * 2;
      canvas.drawRect(
        Rect.fromLTWH(x, size.height - h, barWidth, h),
        paint,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _BarPainter oldDelegate) => oldDelegate.values != values;
}

class _CodePainter extends CustomPainter {
  _CodePainter(this.kind, this.value);

  final String kind;
  final String value;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = const Color(0xFF111827);
    if (kind == 'Barcode') {
      for (var i = 0; i < value.length; i++) {
        final x = (i + 1) * (size.width / (value.length + 2));
        final w = 1.0 + (value.codeUnitAt(i) % 3);
        canvas.drawRect(Rect.fromLTWH(x, 0, w, size.height), paint);
      }
      return;
    }
    const modules = 8;
    final cell = size.shortestSide / modules;
    for (var y = 0; y < modules; y++) {
      for (var x = 0; x < modules; x++) {
        final on = (value.hashCode + x * 17 + y * 31) & 1 == 0;
        if (on) {
          canvas.drawRect(Rect.fromLTWH(x * cell, y * cell, cell, cell), paint);
        }
      }
    }
  }

  @override
  bool shouldRepaint(covariant _CodePainter oldDelegate) =>
      oldDelegate.kind != kind || oldDelegate.value != value;
}
