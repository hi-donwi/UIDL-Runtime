import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:uidl_flutter/theme/grid_columns.dart';
import 'package:uidl_flutter/uidl_flutter.dart';

/// The rows of a grid are as high as their contents, and it has the columns its document names.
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

  Map<String, dynamic> grid(
    List<Map<String, dynamic>> children, {
    String id = 'grid',
    Map<String, dynamic>? style,
    Object? columns,
  }) =>
      node(
        'GridView',
        id,
        props: {
          if (columns != null) 'style': {'gridTemplateColumns': columns},
        },
        style: style,
        children: children,
      );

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

  group('the columns', () {
    // The widths that a browser gives the same grid, with a gap of 16 pixels.
    for (final (css, width, cells, expected) in <(String, double, int, List<double>)>[
      ('repeat(3, minmax(0, 1fr))', 632, 4, [200, 200, 200]),
      ('repeat(4, minmax(0, 1fr)) 90px', 554, 5, [100, 100, 100, 100, 90]),
      ('1fr 1.4fr', 256, 2, [100, 140]),
      ('minmax(0, 2fr) minmax(0, 1fr)', 316, 2, [200, 100]),
      ('100px 25% 1fr', 432, 3, [100, 108, 192]),
      ('10rem 2em', 432, 2, [160, 32]),
      ('  REPEAT( 2 , 50px   1fr )  ', 348, 4, [50, 100, 50, 100]),
      ('minmax(250px, 1fr) 1fr 1fr', 432, 3, [250, 75, 75]),
      ('minmax(50px, 100px) 1fr', 416, 2, [100, 300]),
      ('minmax(50px, 100px) minmax(50px, 300px)', 316, 2, [100, 200]),
      ('minmax(300px, 200px) 1fr', 416, 2, [300, 100]),
      ('0.25fr 0.25fr', 416, 2, [100, 100]),
      ('0fr 1fr', 116, 2, [0, 100]),
      ('max(100px, 50%) 1fr', 416, 2, [208, 192]),
      ('repeat(auto-fit, minmax(180px, 1fr))', 400, 4, [192, 192]),
      ('repeat(auto-fit, minmax(180px, 1fr))', 768, 4, [180, 180, 180, 180]),
      ('repeat(auto-fit, minmax(180px, 1fr))', 800, 2, [392, 392]),
      ('repeat(auto-fill, minmax(180px, 1fr))', 800, 2, [188, 188, 188, 188]),
      ('repeat(auto-fit, minmax(0, 1fr))', 332, 3, [100, 100, 100]),
      ('repeat(auto-fill, 100px)', 400, 6, [100, 100, 100]),
      ('100px repeat(auto-fill, minmax(100px, 1fr)) 50px', 448, 6, [100, 125, 125, 50]),
      ('repeat(auto-fit, minmax(min(100%, 20rem), 1fr))', 358, 3, [358]),
      ('repeat(auto-fit, minmax(min(100%, 20rem), 1fr))', 256, 3, [256]),
      ('repeat(auto-fit, minmax(min(100%, 20rem), 1fr))', 700, 3, [342, 342]),
    ]) {
      test('of "${css.trim()}" for $cells cells on $width', () {
        final widths = UidlGridColumns.parse(css)!.widths(width, 16, cells);
        expect(widths, [for (final each in expected) closeTo(each, 0.001)]);
      });
    }

    for (final (css, width, expected) in <(String, double, List<double>)>[
      ('repeat(auto-fit, minmax(360px, 1fr))', 300, [300]),
      ('repeat(3, 200px)', 332, [100, 100, 100]),
      ('300px 100px', 216, [150, 50]),
      ('1fr 1fr', 10, [0, 0]),
      ('auto 1fr', 216, [100, 100]),
    ]) {
      test('of "$css" stay inside a grid of $width', () {
        expect(UidlGridColumns.parse(css)!.widths(width, 16, 3), expected);
      });
    }

    for (final css in [
      '',
      'none',
      'subgrid',
      '1fr nonsense',
      '-10px 1fr',
      '1fr)',
      'repeat(2)',
      'repeat(0, 1fr)',
      'repeat(2, )',
      'repeat(auto-fill, 1fr)',
      'repeat(auto-fill, 100px) repeat(auto-fit, 100px)',
      'minmax(1fr, 100px)',
      'minmax(100px)',
      'calc(100% - 10px)',
      'min()',
      'min(' * 10000,
      3,
      ['1fr'],
    ]) {
      test('are not read from ${'$css'.length > 60 ? 'a very long value' : '"$css"'}', () {
        expect(UidlGridColumns.parse(css), isNull);
      });
    }

    test('are never so many that the app stops', () {
      for (final css in ['repeat(999999999, 1fr)', 'repeat(auto-fill, 0px)', 'repeat(auto-fill, 0.001px)']) {
        expect(UidlGridColumns.parse(css)!.widths(1e9, 0, 5).length, 100);
      }
    });

    testWidgets('are those of the document, and follow the width inside its padding', (tester) async {
      final root = grid(
        columns: 'repeat(auto-fit, minmax(100px, 1fr))',
        style: {'gap': 'gap-4', 'padding': 'p-2'},
        [for (final id in ['a', 'b', 'c', 'd']) text(id, id)],
      );
      await show(tester, root, width: 348);
      expect(rect(tester, 'a'), const Rect.fromLTWH(8, 8, 100, 20));
      expect(rect(tester, 'b').left, 124);
      expect(rect(tester, 'c').right, 340);
      expect(rect(tester, 'd').topLeft, const Offset(8, 44));

      await show(tester, root, width: 1000);
      expect(rect(tester, 'd'), const Rect.fromLTWH(758, 8, 234, 20));

      await show(tester, root, width: 200);
      expect(rect(tester, 'b'), const Rect.fromLTWH(8, 44, 184, 20));
    });

    testWidgets('start at the right in a language that does', (tester) async {
      await show(tester, grid(columns: '1fr 3fr', [text('a', 'a'), text('b', 'b')]), direction: TextDirection.rtl);

      expect(rect(tester, 'a'), const Rect.fromLTWH(300, 0, 100, 20));
      expect(rect(tester, 'b').left, 0);
    });

    testWidgets('are two where the document names none, or some that are not read', (tester) async {
      for (final columns in [null, 'subgrid', 4]) {
        await show(tester, grid(columns: columns, [text('a', 'a'), text('b', 'b'), text('c', 'c')]));
        expect(rect(tester, 'b').left, 200);
        expect(rect(tester, 'c').left, 0);
      }
    });

    for (final display in [
      'grid grid-cols-1 md:grid-cols-3',
      {'base': 'grid grid-cols-1', 'md': 'grid-cols-3'},
      'grid md:grid-cols-3 dark:grid-cols-4',
    ]) {
      testWidgets('are those of the classes "$display" for the width of the screen', (tester) async {
        final root = grid(style: {'display': display}, [text('a', 'a'), text('b', 'b'), text('c', 'c')]);
        await show(tester, root, width: 767);
        expect(rect(tester, 'b').left, 0);
        expect(rect(tester, 'b').width, 767);

        await show(tester, root, width: 900);
        expect(rect(tester, 'b').left, 300);
        expect(rect(tester, 'c').left, 600);
      });
    }

    testWidgets('of the props win over the classes', (tester) async {
      await show(
        tester,
        grid(columns: '100px 1fr', style: {'display': 'grid grid-cols-4'}, [text('a', 'a'), text('b', 'b')]),
      );
      expect(rect(tester, 'b').left, 100);
    });

    testWidgets('may change with the width, while a field keeps its state and the focus', (tester) async {
      final root = grid(columns: 'repeat(auto-fit, minmax(200px, 1fr))', [
        for (var i = 0; i < 4; i++) text('cell $i', 'cell-$i'),
        node('TextField', 'field', props: {'label': 'Name'}),
      ]);
      await show(tester, root, width: 1000);
      await tester.tap(find.byType(TextField));
      await tester.pump();
      final before = tester.state(find.byType(TextField));

      for (final width in [300.0, 700.0, 450.0, 1000.0]) {
        await show(tester, root, width: width);
        expect(tester.takeException(), isNull);
        expect(tester.state(find.byType(TextField)), same(before), reason: 'on $width');
        expect(tester.testTextInput.hasAnyClients, isTrue, reason: 'on $width');
      }
    });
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
