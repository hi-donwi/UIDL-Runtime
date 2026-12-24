import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:uidl_flutter/uidl_flutter.dart';

/// A row on a narrow screen: its children give way instead of going past its edge.
void main() {
  const long = 'A long text that takes several lines when the screen is narrow';

  var ids = 0;
  Map<String, dynamic> node(
    String type, {
    String? id,
    Map<String, dynamic> props = const {},
    Map<String, dynamic>? style,
    List<Map<String, dynamic>> children = const [],
  }) =>
      {'id': id ?? 'node${ids++}', 'type': type, 'props': props, 'style': ?style, 'children': children};

  Map<String, dynamic> text(String value, {String? id}) => node('Text', id: id, props: {'value': value});

  Map<String, dynamic> button(String label, {String? id}) => node('Button', id: id, props: {'label': label});

  Future<void> show(WidgetTester tester, Map<String, dynamic> root, {double width = 400, ComponentRegistry? registry}) {
    tester.view
      ..physicalSize = Size(width, 600)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    return tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: UidlRenderer(
          registry: registry,
          document: UidlDocument.fromJson({'version': '1.0.0', 'id': 'page', 'name': 'Page', 'root': root}),
        ),
      ),
    ));
  }

  Rect rect(WidgetTester tester, String id) => tester.getRect(find.byKey(ValueKey(id)));

  group('a long text', () {
    for (final type in ['Row', 'Navbar', 'Toolbar', 'PageBar']) {
      testWidgets('goes on below in a $type, and leaves the rest as it is', (tester) async {
        await show(tester, node(type, children: [text(long, id: 'long'), text('Total', id: 'short'), button('Go', id: 'go')]));

        expect(tester.takeException(), isNull);
        expect(rect(tester, 'long').height, greaterThan(20));
        expect(rect(tester, 'short').height, 20);
        expect(rect(tester, 'go').right, lessThanOrEqualTo(400));
      });
    }

    testWidgets('stays on one line where it fits', (tester) async {
      await show(tester, node('Row', children: [text(long, id: 'long'), text('Total', id: 'short')]), width: 1200);

      expect(rect(tester, 'long').height, 20);
      expect(rect(tester, 'short').left, rect(tester, 'long').right);
    });

    testWidgets('goes on below in a column in a row, and in a row in a row', (tester) async {
      await show(
        tester,
        node('Row', children: [
          node('Column', children: [text(long, id: 'column')]),
          node('Row', children: [text(long, id: 'row'), button('Go', id: 'go')]),
        ]),
      );

      expect(tester.takeException(), isNull);
      expect(rect(tester, 'column').height, greaterThan(20));
      expect(rect(tester, 'row').height, greaterThan(20));
      expect(rect(tester, 'go').right, lessThanOrEqualTo(400.01));
    });

    testWidgets('keeps the gap and the padding of its row', (tester) async {
      await show(
        tester,
        node('Row', style: {'gap': 'gap-4', 'padding': 'p-2'}, children: [text(long, id: 'long'), button('Go', id: 'go')]),
      );

      expect(tester.takeException(), isNull);
      expect(rect(tester, 'long').left, 8);
      expect(rect(tester, 'go').left - rect(tester, 'long').right, closeTo(16, 0.01));
      expect(rect(tester, 'go').right, lessThanOrEqualTo(392.01));
    });

    testWidgets('gives way before the label of a button', (tester) async {
      await show(tester, node('Row', children: [text('Several short words'), button('Save it now', id: 'save')]), width: 330);

      expect(tester.takeException(), isNull);
      expect(tester.getSize(find.text('Save it now')).height, 20);
      expect(tester.getSize(find.text('Several short words')).height, greaterThan(20));
    });
  });

  testWidgets('buttons that do not fit beside each other all stay in view', (tester) async {
    await show(tester, node('Row', children: [button('Import all data', id: 'a'), button('Export all data', id: 'b')]), width: 300);

    expect(tester.takeException(), isNull);
    expect(rect(tester, 'b').right, lessThanOrEqualTo(300.01));
    expect(tester.getSize(find.text('Import all data')).height, greaterThan(20));
  });

  testWidgets('labels break between words when even the longest words do not fit', (tester) async {
    await show(
      tester,
      node('Row', children: [
        text('An overview of everything'),
        node('Row', children: [button('Save all'), button('Send all', id: 'send')]),
      ]),
    );

    expect(tester.takeException(), isNull);
    expect(rect(tester, 'send').right, lessThanOrEqualTo(400.01));
    expect(tester.getSize(find.text('Save all')).height, 40);
    expect(tester.getSize(find.text('Send all')).height, 40);
  });

  group('in a row and in a column in a row,', () {
    final fields = <String, Map<String, dynamic>>{
      'TextField': {'label': 'Name'},
      'Textarea': {'label': 'Notes'},
      'ListView': {},
      'GridView': {},
      'Chart': {
        'type': 'bar',
        'xKey': 'x',
        'yKey': 'y',
        'data': [
          {'x': 'a', 'y': 1},
        ],
      },
      'KanbanBoard': {
        'columns': [
          {'id': 'a', 'title': 'A'},
        ],
      },
      'AspectRatio': {},
      'VideoPlayer': {},
    };
    for (final MapEntry(key: type, value: props) in fields.entries) {
      testWidgets('a $type has a width', (tester) async {
        for (final inColumn in [false, true]) {
          for (final width in [1200.0, 300.0]) {
            final field = node(type, id: 'field', props: props);
            await show(
              tester,
              node('Row', children: [
                if (inColumn) node('Column', children: [field]) else field,
                text('end', id: 'end'),
              ]),
              width: width,
            );

            expect(tester.takeException(), isNull, reason: 'in a column: $inColumn, on $width');
            expect(rect(tester, 'end').left, inInclusiveRange(200, 320));
            expect(rect(tester, 'end').right, lessThanOrEqualTo(width + 0.01));
          }
        }
      });
    }

    testWidgets('a TextField can be typed in', (tester) async {
      await show(tester, node('Row', children: [node('TextField', props: {'label': 'Name'}), button('Go')]));
      await tester.enterText(find.byType(TextField), 'Ann');
      expect(find.text('Ann'), findsOneWidget);
    });
  });

  testWidgets('a TextField below others has the whole width, as before', (tester) async {
    await show(tester, node('Column', children: [node('TextField', id: 'field', props: {'label': 'Name'})]), width: 700);
    expect(rect(tester, 'field').width, 700);
  });

  group('an Expanded', () {
    testWidgets('takes what the others of a Row leave', (tester) async {
      await show(
        tester,
        node('Row', children: [
          node('Expanded', children: [text('a')]),
          node('Expanded', props: {'flex': 3}, children: [text('b', id: 'b')]),
          text('end', id: 'end'),
        ]),
      );

      expect(tester.takeException(), isNull);
      expect(rect(tester, 'end').right, closeTo(400, 0.01));
      expect(rect(tester, 'b').left, closeTo(rect(tester, 'end').left / 4, 0.01));
    });

    testWidgets('keeps room for its longest word when the others do not fit', (tester) async {
      await show(
        tester,
        node('Row', children: [
          text(long),
          node('Expanded', children: [text('Remaining', id: 'rest')]),
        ]),
        width: 300,
      );

      expect(tester.takeException(), isNull);
      expect(rect(tester, 'rest').height, 20);
      expect(rect(tester, 'rest').right, closeTo(300, 0.01));
    });

    testWidgets('is as wide as its child in a row in a row, and in a column', (tester) async {
      for (final type in ['Row', 'Column']) {
        await show(
          tester,
          node('Row', children: [
            node(type, children: [
              node('Expanded', children: [text('a', id: 'a')]),
              node('Spacer'),
            ]),
          ]),
        );
        expect(tester.takeException(), isNull, reason: type);
        expect(rect(tester, 'a').width, lessThan(20), reason: type);
      }
    });
  });

  testWidgets('a component of the host that measures its room still works', (tester) async {
    final registry = ComponentRegistry()
      ..register('Measured', (context, node, props, children, onEvent) {
        return LayoutBuilder(builder: (context, room) => Text('up to ${room.maxWidth}', key: ValueKey(node.id)));
      });
    final measured = node('Measured', id: 'measured');
    await show(tester, node('Row', children: [text(long, id: 'long'), measured]), registry: registry);

    expect(tester.takeException(), isNull);
    expect(rect(tester, 'long').height, greaterThan(20));
    expect(rect(tester, 'measured').right, lessThanOrEqualTo(400.01));
  });

  testWidgets('a row changes with the screen and with its children', (tester) async {
    Map<String, dynamic> row(String value) => node('Row', id: 'row', children: [text(value, id: 'text'), button('Go', id: 'go')]);
    await show(tester, row(long));
    expect(rect(tester, 'text').height, greaterThan(20));
    await show(tester, row('Short'));
    expect(rect(tester, 'text').height, 20);
    expect(rect(tester, 'go').left, rect(tester, 'text').right);
    await show(tester, row(long), width: 1200);
    expect(rect(tester, 'text').height, 20);
    expect(tester.takeException(), isNull);
  });

  testWidgets('rows deep inside each other are laid out in time', (tester) async {
    var root = node('Row', children: [text(long), text(long)]);
    for (var i = 0; i < 40; i++) {
      root = node('Row', children: [
        text(long),
        node('ListView', children: [root]),
      ]);
    }
    final watch = Stopwatch()..start();
    await show(tester, root);
    while (tester.takeException() != null) {}

    expect(watch.elapsed, lessThan(const Duration(seconds: 20)));
  });
}
