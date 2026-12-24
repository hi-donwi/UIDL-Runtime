import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:uidl_flutter/uidl_flutter.dart';

/// Rows, bars and columns place their children as the style of the document says.
void main() {
  Map<String, dynamic> node(
    String type,
    String id, {
    Map<String, dynamic> props = const {},
    Map<String, dynamic>? style,
    List<Map<String, dynamic>> children = const [],
  }) =>
      {'id': id, 'type': type, 'props': props, 'style': ?style, 'children': children};

  Map<String, dynamic> box(String id, double width, double height) =>
      node('Container', id, props: {'width': width, 'height': height});

  /// Two boxes, 40 and 60 wide, and 20 and 50 high.
  final boxes = [box('a', 40, 20), box('b', 60, 50)];

  Future<void> show(WidgetTester tester, Map<String, dynamic> root, {bool scrolls = false}) async {
    tester.view
      ..physicalSize = const Size(400, 300)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final page = UidlRenderer(
      document: UidlDocument.fromJson({'version': '1.0.0', 'id': 'page', 'name': 'Page', 'root': root}),
    );
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: scrolls ? SingleChildScrollView(child: page) : page)));
    expect(tester.takeException(), isNull);
  }

  Rect rect(WidgetTester tester, String id) => tester.getRect(find.byKey(ValueKey(id)));

  for (final type in ['Row', 'Navbar', 'Toolbar']) {
    group('a $type', () {
      const lefts = {
        'start': (0.0, 40.0),
        'center': (150.0, 190.0),
        'end': (300.0, 340.0),
        'space-between': (0.0, 340.0),
        'space-around': (75.0, 265.0),
        'space-evenly': (100.0, 240.0),
      };
      for (final MapEntry(key: value, value: (a, b)) in lefts.entries) {
        testWidgets('shares its width by justifyContent: $value', (tester) async {
          await show(tester, node(type, 'row', style: {'justifyContent': value}, children: boxes));
          expect((rect(tester, 'a').left, rect(tester, 'b').left), (a, b));
        });
      }

      const tops = {'start': 0.0, 'center': 15.0, 'end': 30.0, 'stretch': 0.0, 'sideways': 15.0};
      for (final MapEntry(key: value, value: top) in tops.entries) {
        for (final scrolls in [false, true]) {
          testWidgets('places a low child by alignItems: $value${scrolls ? ' on a page that scrolls' : ''}',
              (tester) async {
            final row = node(type, 'row', style: {'alignItems': value}, children: boxes);
            await show(tester, node('Column', 'page', children: [row]), scrolls: scrolls);
            expect(rect(tester, 'a').top - rect(tester, 'b').top, top);
          });
        }
      }

      testWidgets('reads a responsive value at its base', (tester) async {
        final style = {
          'justifyContent': {'base': 'end', 'md': 'start'},
          'alignItems': {'base': 'end', 'md': 'start'},
        };
        await show(tester, node('Column', 'page', children: [node(type, 'row', style: style, children: boxes)]));
        expect(rect(tester, 'a').topLeft, const Offset(300, 30));
      });

      testWidgets('puts the first lines of its texts on one line by alignItems: baseline', (tester) async {
        final texts = [
          node('Text', 'large', props: {'value': 'Total'}, style: {'fontSize': 'text-4xl'}),
          node('Text', 'small', props: {'value': 'IDR'}, style: {'fontSize': 'text-sm'}),
        ];
        await show(tester, node(type, 'row', style: {'alignItems': 'baseline'}, children: texts));
        // The baseline of the test font is at three quarters of its line.
        final bottoms = [for (final id in ['large', 'small']) rect(tester, id).bottom];
        expect(bottoms[1], lessThan(bottoms[0]));
        expect(rect(tester, 'small').top, greaterThan(rect(tester, 'large').top));
      });

      testWidgets('goes by its props first', (tester) async {
        final row = node(
          type,
          'row',
          props: {'mainAxisAlignment': 'spaceBetween', 'crossAxisAlignment': 'end'},
          style: {'justifyContent': 'center', 'alignItems': 'start'},
          children: boxes,
        );
        await show(tester, node('Column', 'page', children: [row]));
        expect((rect(tester, 'a').left, rect(tester, 'b').left), (0, 340));
        expect(rect(tester, 'a').top, 30);
      });
    });
  }

  testWidgets('a Row reads each name of mainAxisAlignment', (tester) async {
    for (final MapEntry(key: value, value: left) in {'center': 150.0, 'spaceEvenly': 100.0, 'space-around': 75.0}.entries) {
      await show(tester, node('Row', 'row', props: {'mainAxisAlignment': value}, children: boxes));
      expect(rect(tester, 'a').left, left, reason: value);
    }
  });

  group('a Column', () {
    for (final MapEntry(key: value, value: left)
        in {'center': 180.0, 'end': 360.0, 'start': 0.0, 'stretch': 0.0, 'baseline': 0.0}.entries) {
      for (final scrolls in [false, true]) {
        testWidgets('places its children across the page by alignItems: $value${scrolls ? ', also where it scrolls' : ''}',
            (tester) async {
          final column = node('Column', 'column', style: {'alignItems': value}, children: boxes);
          await show(tester, node('Column', 'page', children: [column]), scrolls: scrolls);
          expect(rect(tester, 'a').left, left);
        });
      }
    }

    testWidgets('shares its height by justifyContent', (tester) async {
      await show(tester, node('Column', 'column', style: {'justifyContent': 'space-between'}, children: boxes));
      expect((rect(tester, 'a').top, rect(tester, 'b').bottom), (0, 300));
    });

    testWidgets('has the space of its padding on both sides', (tester) async {
      final style = {'alignItems': 'end', 'padding': 'p-4'};
      await show(tester, node('Column', 'page', children: [node('Column', 'column', style: style, children: boxes)]));
      expect(rect(tester, 'a').right, 384);
    });

    // There it is as wide as what is in it, in the React runtime too.
    for (final (parent, style) in [
      ('Row', null),
      ('Wrap', null),
      ('Column', {'alignItems': 'end'}),
    ]) {
      testWidgets('keeps its own width in a $parent${style == null ? '' : ' that ends at the right'}', (tester) async {
        final column = node('Column', 'column', style: {'alignItems': 'center'}, children: boxes);
        await show(tester, node(parent, 'parent', style: style, children: [column, box('c', 30, 30)]));
        expect(rect(tester, 'column').width, 60);
        expect(rect(tester, 'a').center.dx, rect(tester, 'b').center.dx);
      });
    }

    testWidgets('is as wide as its children where crossAxisAlignment centres them', (tester) async {
      final column = node('Column', 'column', props: {'crossAxisAlignment': 'center'}, children: boxes);
      await show(tester, node('Column', 'page', children: [column]));
      expect(rect(tester, 'a').left, 10);
    });
  });
}
