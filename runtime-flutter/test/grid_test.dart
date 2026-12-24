import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:uidl_flutter/uidl_flutter.dart';

/// The rows of a grid are as high as their contents.
void main() {
  const long = 'A long text that takes several lines when the screen is narrow, and then some more lines of it';

  Map<String, dynamic> node(
    String type,
    String id, {
    Map<String, dynamic> props = const {},
    Map<String, dynamic>? style,
    List<Map<String, dynamic>> children = const [],
  }) =>
      {'id': id, 'type': type, 'props': props, 'style': ?style, 'children': children};

  Map<String, dynamic> text(String value, String id) => node('Text', id, props: {'value': value});

  Map<String, dynamic> grid(List<Map<String, dynamic>> children, {String id = 'grid', Map<String, dynamic>? style}) =>
      node('GridView', id, style: style, children: children);

  Future<void> show(
    WidgetTester tester,
    Map<String, dynamic> root, {
    double width = 400,
    TextDirection direction = TextDirection.ltr,
    ComponentRegistry? registry,
  }) {
    tester.view
      ..physicalSize = Size(width, 600)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    return tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: Directionality(
          textDirection: direction,
          child: UidlRenderer(
            registry: registry,
            document: UidlDocument.fromJson({'version': '1.0.0', 'id': 'page', 'name': 'Page', 'root': root}),
          ),
        ),
      ),
    ));
  }

  Rect rect(WidgetTester tester, String id) => tester.getRect(find.byKey(ValueKey(id)));

  testWidgets('a row is as high as its highest cell, and the others fill it', (tester) async {
    await show(tester, grid(style: {'gap': 'gap-4', 'padding': 'p-2'}, [
      text(long, 'a'),
      node('Container', 'b', children: [text('b', 'b-text')]),
      text('c', 'c'),
      text('d', 'd'),
    ]));

    expect(tester.takeException(), isNull);
    expect(rect(tester, 'a').topLeft, const Offset(8, 8));
    expect(rect(tester, 'a').height, greaterThan(100));
    expect(rect(tester, 'b').height, closeTo(rect(tester, 'a').height, 0.01));
    expect(rect(tester, 'b-text').top, 8);
    expect(rect(tester, 'c').top - rect(tester, 'a').bottom, 16);
    expect(rect(tester, 'c').height, 20);
    expect(rect(tester, 'd').height, 20);
    expect(rect(tester, 'grid').height, rect(tester, 'd').bottom + 8);
  });

  testWidgets('contents higher than they are wide stay in their cell', (tester) async {
    await show(tester, node('Column', 'column', children: [
      grid([
        node('Column', 'a', children: [for (var i = 0; i < 20; i++) text('line $i', 'line-$i')]),
        text('b', 'b'),
      ]),
      text('below', 'below'),
    ]));

    expect(tester.takeException(), isNull);
    expect(rect(tester, 'a').height, 400);
    expect(rect(tester, 'below').top, rect(tester, 'line-19').bottom);
  });

  testWidgets('the last cell of an odd number is as wide as the others', (tester) async {
    await show(tester, grid([text('a', 'a'), text('b', 'b'), text('c', 'c')]));

    expect(rect(tester, 'c').left, 0);
    expect(rect(tester, 'c').width, 200);
    expect(rect(tester, 'c').top, rect(tester, 'a').bottom);
  });

  testWidgets('a grid starts at the right in a language that does', (tester) async {
    await show(tester, grid(style: {'gap': 'gap-4'}, [text('a', 'a'), text('b', 'b')]), direction: TextDirection.rtl);

    expect(rect(tester, 'a').right, 400);
    expect(rect(tester, 'b').left, 0);
    expect(rect(tester, 'a').left - rect(tester, 'b').right, 16);
  });

  testWidgets('a row follows a cell that grows and shrinks by itself', (tester) async {
    final height = ValueNotifier(10.0);
    addTearDown(height.dispose);
    final registry = ComponentRegistry()
      ..register('Growing', (context, node, props, children, onEvent) {
        return ValueListenableBuilder(
          valueListenable: height,
          builder: (context, height, _) => SizedBox(key: ValueKey(node.id), height: height),
        );
      });
    await show(tester, grid([node('Growing', 'a'), text('b', 'b'), text('c', 'c')]), registry: registry);
    expect(rect(tester, 'c').top, 20);

    height.value = 90;
    await tester.pump();
    expect(rect(tester, 'c').top, 90);
    expect(rect(tester, 'b').height, closeTo(90, 0.01));

    height.value = 30;
    await tester.pump();
    expect(rect(tester, 'c').top, 30);
    expect(rect(tester, 'b').height, closeTo(30, 0.01));
  });

  testWidgets('a field keeps its state and the focus when cells before it come and go', (tester) async {
    Map<String, dynamic> withCells(int count) => grid([
          for (var i = 0; i < count; i++) text('cell $i', 'cell-$i'),
          node('TextField', 'field', props: {'label': 'Name'}),
          text('last', 'last'),
        ]);
    await show(tester, withCells(1));
    await tester.tap(find.byType(TextField));
    await tester.pump();
    final before = tester.state(find.byType(TextField));

    for (final count in [2, 3, 0, 1]) {
      await show(tester, withCells(count));
      expect(tester.takeException(), isNull);
      expect(tester.state(find.byType(TextField)), same(before), reason: 'after $count cells');
      expect(tester.testTextInput.hasAnyClients, isTrue, reason: 'after $count cells');
    }
  });

  testWidgets('a button in a cell can be pressed, and a field typed in', (tester) async {
    await show(tester, grid([
      node('TextField', 'field', props: {'label': 'Name'}),
      node('Column', 'cell', children: [
        node('Button', 'button', props: {'label': 'Go'}),
      ]),
    ]));

    await tester.enterText(find.byType(TextField), 'Ann');
    expect(find.text('Ann'), findsOneWidget);
    expect(find.text('Go').hitTestable(), findsOneWidget);
  });

  testWidgets('a Spacer takes the room that a higher cell leaves', (tester) async {
    await show(tester, grid([
      node('Column', 'cell', children: [text('above', 'above'), node('Spacer', 'space'), text('below', 'below')]),
      node('Column', 'high', children: [for (var i = 0; i < 5; i++) text('line $i', 'line-$i')]),
    ]));

    expect(tester.takeException(), isNull);
    expect(rect(tester, 'below').bottom, closeTo(100, 0.01));
  });

  for (final parent in ['GridView', 'Column', 'ListView']) {
    for (final type in ['Column', 'Card']) {
      testWidgets('a Spacer takes no room in a $type in a $parent, where there is no free space', (tester) async {
        await show(tester, node('ListView', 'page', children: [
          node(parent, 'parent', children: [
            node(type, 'cell', children: [text('above', 'above'), node('Spacer', 'space'), text('below', 'below')]),
          ]),
        ]));

        expect(tester.takeException(), isNull);
        expect(rect(tester, 'below').top, rect(tester, 'above').bottom);
      });
    }

    testWidgets('a Stack of children at a place has room in a $parent', (tester) async {
      await show(tester, node('ListView', 'page', children: [
        node(parent, 'parent', children: [
          node('Stack', 'stack', children: [
            node('Positioned', 'corner', props: {'right': 0, 'bottom': 0}, children: [text('x', 'x')]),
          ]),
        ]),
      ]));

      expect(tester.takeException(), isNull);
      expect(rect(tester, 'stack').height, 320);
      expect(rect(tester, 'x').bottomRight, rect(tester, 'stack').bottomRight);
    });
  }

  testWidgets('a grid higher than the screen scrolls, and builds only what is in sight', (tester) async {
    await show(tester, grid([for (var i = 0; i < 400; i++) text('cell $i', 'cell-$i')]));

    expect(tester.takeException(), isNull);
    expect(find.text('cell 0'), findsOneWidget);
    expect(find.text('cell 399'), findsNothing);
    await tester.drag(find.byKey(const ValueKey('grid')), const Offset(0, -10000));
    await tester.pumpAndSettle();
    expect(find.text('cell 399'), findsOneWidget);
  });

  testWidgets('grids deep inside each other are laid out in time', (tester) async {
    var root = grid([text(long, 'a'), text('b', 'b')], id: 'grid-0');
    for (var i = 1; i < 40; i++) {
      root = grid(id: 'grid-$i', [
        node('Container', 'cell-$i', children: [root]),
        node('Column', 'long-$i', children: [for (var j = 0; j < 40; j++) text('$j', 'long-$i-$j')]),
      ]);
    }
    final watch = Stopwatch()..start();
    await show(tester, node('ListView', 'list', children: [root]), width: 2000);

    expect(tester.takeException(), isNull);
    expect(watch.elapsed, lessThan(const Duration(seconds: 20)));
  });

  group('in a cell,', () {
    for (final type in ComponentRegistry.catalogWidgetTypes) {
      testWidgets('a $type is shown', (tester) async {
        final props = {
          'label': 'Label',
          'value': type == 'Slider' ? 1 : 'a',
          'data': 'data',
          'width': 40,
          'height': 40,
        };
        for (final width in [1200.0, 400.0]) {
          await show(
            tester,
            node('Column', 'column', children: [
              grid([node(type, 'cell', props: props, children: [text('a', 'a')]), text(long, 'long')]),
              text('below', 'below'),
            ]),
            width: width,
          );
          expect(tester.takeException(), isNull, reason: 'on $width');
          expect(rect(tester, 'below').top, rect(tester, 'grid').bottom);
        }
      });
    }
  });
}
