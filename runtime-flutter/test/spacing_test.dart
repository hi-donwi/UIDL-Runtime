import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:uidl_flutter/uidl_flutter.dart';

/// The spaces and text sizes a document writes in `style`, as numbers or as the classes of the
/// reference renderer.
void main() {
  Future<void> show(WidgetTester tester, Map<String, dynamic> root, {Map<String, dynamic>? data}) {
    return tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: UidlRenderer(
          document: UidlDocument.fromJson({
            'version': '1.0.0',
            'id': 'page',
            'name': 'Page',
            'root': root,
          }),
          initialData: data,
        ),
      ),
    ));
  }

  Map<String, dynamic> parent(String type, Map<String, dynamic> style) => {
        'id': 'parent',
        'type': type,
        'style': style,
        'children': [
          for (final id in ['a', 'b'])
            {
              'id': id,
              'type': 'Text',
              'props': {'value': id},
            },
        ],
      };

  Rect rect(WidgetTester tester, String id) => tester.getRect(find.byKey(ValueKey(id)));

  group('the gap of a', () {
    for (final type in ['Column', 'Container', 'Card', 'Panel', 'Form', 'Sidebar']) {
      testWidgets('$type is between its children', (tester) async {
        await show(tester, parent(type, {'gap': 'gap-4'}));
        expect(rect(tester, 'b').top - rect(tester, 'a').bottom, 16);
      });
    }

    for (final type in ['Row', 'Navbar', 'Toolbar']) {
      testWidgets('$type is between its children', (tester) async {
        await show(tester, parent(type, {'gap': 'gap-2'}));
        expect(rect(tester, 'b').left - rect(tester, 'a').right, 8);
      });
    }

    testWidgets('GridView is between its columns and rows', (tester) async {
      final grid = parent('GridView', {'gap': 'gap-3'});
      grid['children'] = [
        for (final id in ['a', 'b', 'c'])
          {
            'id': id,
            'type': 'Text',
            'props': {'value': id},
          },
      ];
      await show(tester, grid);

      expect(rect(tester, 'b').left - rect(tester, 'a').right, 12);
      expect(rect(tester, 'c').top - rect(tester, 'a').bottom, 12);
    });

    testWidgets('Form is between the items of a repeat too', (tester) async {
      await show(
        tester,
        {
          'id': 'form',
          'type': 'Form',
          'style': {'gap': 'gap-6'},
          'children': [
            {
              'id': 'row',
              'type': 'Text',
              'repeat': {'dataSource': 'rows', 'itemName': 'row'},
              'props': {
                'value': {r'$bind': 'local.row'},
              },
            },
            {
              'id': 'after',
              'type': 'Text',
              'props': {'value': 'after'},
            },
          ],
        },
        data: {
          'rows': ['one', 'two'],
        },
      );

      final one = tester.getRect(find.text('one'));
      final two = tester.getRect(find.text('two'));
      expect(two.top - one.bottom, 24);
      expect(rect(tester, 'after').top - two.bottom, 24);
    });

    testWidgets('Column is a number of pixels, a responsive value at its base, or none', (tester) async {
      Future<double> gapOf(Object? gap) async {
        await show(tester, parent('Column', {'gap': ?gap}));
        return rect(tester, 'b').top - rect(tester, 'a').bottom;
      }

      expect(await gapOf(10), 10);
      expect(await gapOf('gap-[7px]'), 7);
      expect(await gapOf({'base': 'gap-2', 'md': 'gap-8'}), 8);
      expect(await gapOf(null), 0);
      expect(await gapOf('gap-x-4'), 0);
      expect(await gapOf(-4), 0);
    });
  });

  group('the padding of a', () {
    for (final type in ['Column', 'Row', 'Container', 'Form', 'Sidebar', 'Navbar', 'Toolbar']) {
      testWidgets('$type is around its children', (tester) async {
        await show(tester, parent(type, {'padding': 'px-3 py-5'}));
        expect(rect(tester, 'a').left, 12);
        expect(rect(tester, 'a').top, 20);
      });
    }

    testWidgets('Card is its own space around its children', (tester) async {
      Future<double> spaceOf(Map<String, dynamic> style) async {
        await show(tester, parent('Card', {'margin': 0, ...style}));
        return rect(tester, 'a').top;
      }

      expect(await spaceOf({}), 12);
      expect(await spaceOf({'padding': 'p-6'}), 24);
    });

    testWidgets('Form or a ListView can be in its props', (tester) async {
      for (final type in ['Form', 'ListView']) {
        await show(tester, {
          ...parent(type, {'padding': 'p-1'}),
          'props': {
            'padding': [20, 24, 20, 0],
          },
        });
        expect(rect(tester, 'a').topLeft, const Offset(0, 20), reason: type);
      }
    });

    testWidgets('Column is none when it is below zero or no size', (tester) async {
      for (final padding in <Object>[
        -8,
        [4, -8],
        ['a', 'b'],
        'large',
      ]) {
        await show(tester, parent('Column', {'padding': padding}));
        expect(tester.takeException(), isNull, reason: '$padding');
        expect(rect(tester, 'a').topLeft, Offset.zero, reason: '$padding');
      }
    });

    testWidgets('Button is not a space around it', (tester) async {
      await show(tester, {
        'id': 'button',
        'type': 'Button',
        'style': {'padding': 'p-8'},
        'props': {'label': 'Go'},
      });
      expect(tester.getTopLeft(find.byType(UidlRenderer)), Offset.zero);
      expect(rect(tester, 'button').left, 0);
    });

    testWidgets('GridView and a Text is around them', (tester) async {
      await show(tester, parent('GridView', {'padding': 'p-4'}));
      expect(rect(tester, 'a').topLeft, const Offset(16, 16));

      await show(tester, {
        'id': 'text',
        'type': 'Text',
        'style': {'padding': 'p-3'},
        'props': {'value': 'text'},
      });
      expect(rect(tester, 'text').topLeft, const Offset(12, 12));
    });

    test('is read from numbers, lists and classes', () {
      EdgeInsets? read(Object? value) => ThemeResolver.parsePadding(value);

      expect(read(8), const EdgeInsets.all(8));
      expect(read([4, 8]), const EdgeInsets.symmetric(vertical: 4, horizontal: 8));
      expect(read('p-4'), const EdgeInsets.all(16));
      expect(read('px-3 py-1'), const EdgeInsets.symmetric(vertical: 4, horizontal: 12));
      expect(read('pl-1 p-4 px-2'), const EdgeInsets.fromLTRB(4, 16, 8, 16));
      expect(read('pt-2'), const EdgeInsets.only(top: 8));
      expect(read('p-0'), EdgeInsets.zero);
      expect(read({'base': 'p-2', 'lg': 'p-6'}), const EdgeInsets.all(8));
      for (final other in ['', 'md:p-4', 'large', 'm-4', '-p-4', null]) {
        expect(read(other), isNull, reason: '$other');
      }
      expect(ThemeResolver.parsePadding('mx-2 mb-1', prefix: 'm'), const EdgeInsets.fromLTRB(8, 0, 8, 4));
      expect(ThemeResolver.parsePadding('mx-auto', prefix: 'm'), isNull);
    });
  });

  group('a Text', () {
    Future<TextStyle> styleOf(WidgetTester tester, {Object? heading, Map<String, dynamic>? style}) async {
      await show(tester, {
        'id': 'text',
        'type': 'Text',
        'style': ?style,
        'props': {'value': 'Title', 'heading': ?heading},
      });
      return tester.widget<Text>(find.text('Title')).style!;
    }

    testWidgets('has the title of its heading level in the theme', (tester) async {
      final sizes = [
        for (final level in [1, 2, 3, 4, 5, 6]) (await styleOf(tester, heading: level)).fontSize,
      ];
      expect(sizes, [28, 22, 16, 14, 14, 14]);
      expect((await styleOf(tester, heading: '2')).fontSize, 22);
      expect((await styleOf(tester)).fontSize, 14);
      expect((await styleOf(tester, heading: 9)).fontSize, 14);
    });

    testWidgets('has the size, weight and colour of its style, also as a heading', (tester) async {
      final style = await styleOf(
        tester,
        heading: 1,
        style: {'fontSize': 'text-4xl', 'fontWeight': 'font-semibold', 'color': '#FF0000'},
      );
      expect(style.fontSize, 36);
      expect(style.fontWeight, FontWeight.w600);
      expect(style.color, const Color(0xFFFF0000));

      final weightOnly = await styleOf(tester, heading: 1, style: {'fontWeight': 700});
      expect(weightOnly.fontSize, 28);
      expect(weightOnly.fontWeight, FontWeight.w700);
    });

    test('reads a font size and a weight as a number or a class', () {
      expect(ThemeResolver.parseFontSize(24), 24);
      expect(ThemeResolver.parseFontSize('text-xs'), 12);
      expect(ThemeResolver.parseFontSize('text-[13px]'), 13);
      expect(ThemeResolver.parseFontSize({'base': 'text-lg', 'md': 'text-3xl'}), 18);
      expect(ThemeResolver.parseFontSize('text-red-500'), isNull);
      expect(ThemeResolver.parseFontSize(null), isNull);

      expect(ThemeResolver.parseFontWeight('800'), FontWeight.w800);
      expect(ThemeResolver.parseFontWeight('bold'), FontWeight.w700);
      expect(ThemeResolver.parseFontWeight('font-medium'), FontWeight.w500);
      expect(ThemeResolver.parseFontWeight('heavy'), isNull);
      expect(ThemeResolver.parseFontWeight(null), isNull);
    });
  });
}
