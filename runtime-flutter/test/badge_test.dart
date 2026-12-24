import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:uidl_flutter/uidl_flutter.dart';

/// A badge has its own room, and the colours of the reference renderer.
void main() {
  Map<String, dynamic> node(
    String type,
    String id, {
    Map<String, dynamic> props = const {},
    Map<String, dynamic>? style,
    List<Map<String, dynamic>> children = const [],
  }) =>
      {'id': id, 'type': type, 'props': props, 'style': ?style, 'children': children};

  Map<String, dynamic> text(String value, String id) => node('Text', id, props: {'value': value});

  Future<void> show(
    WidgetTester tester,
    Map<String, dynamic> root, {
    double width = 400,
    Brightness brightness = Brightness.light,
  }) {
    tester.view
      ..physicalSize = Size(width, 600)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    return tester.pumpWidget(MaterialApp(
      theme: ThemeData(brightness: brightness),
      home: Scaffold(
        body: UidlRenderer(
          document: UidlDocument.fromJson({'version': '1.0.0', 'id': 'page', 'name': 'Page', 'root': root}),
        ),
      ),
    ));
  }

  Rect rect(WidgetTester tester, String id) => tester.getRect(find.byKey(ValueKey(id)));

  Color? background(WidgetTester tester, String id) {
    final box = find.descendant(of: find.byKey(ValueKey(id)), matching: find.byType(DecoratedBox));
    return (tester.widget<DecoratedBox>(box).decoration as BoxDecoration).color;
  }

  TextStyle styleOf(WidgetTester tester, String value) {
    final text = find.descendant(of: find.text(value), matching: find.byType(RichText));
    return tester.widget<RichText>(text).text.style!;
  }

  testWidgets('a badge stands beside a text in a row, not on it', (tester) async {
    await show(tester, node('Row', 'row', children: [
      text('Rule', 'before'),
      node('Badge', 'badge', props: {'label': 'High Risk'}),
      text('end', 'after'),
    ]));

    final label = tester.getRect(find.text('High Risk'));
    expect(rect(tester, 'badge').left, rect(tester, 'before').right);
    expect(rect(tester, 'after').left, rect(tester, 'badge').right);
    expect(label.left - rect(tester, 'badge').left, 8);
    expect(rect(tester, 'badge').right - label.right, 8);
  });

  testWidgets('a badge stands below a text in a column, from its left edge', (tester) async {
    await show(tester, node('Column', 'column', style: {'padding': 'p-4'}, children: [
      text('Revenue', 'before'),
      node('Badge', 'badge', props: {'label': '+18%'}),
      text('end', 'after'),
    ]));

    expect(rect(tester, 'badge').topLeft, rect(tester, 'before').bottomLeft);
    expect(rect(tester, 'after').top, rect(tester, 'badge').bottom);
    expect(tester.getRect(find.text('+18%')).left, greaterThan(16));
  });

  testWidgets('a badge holds its children', (tester) async {
    await show(tester, node('Row', 'row', children: [
      node('Badge', 'one', children: [text('Pitch Deck', 'deck')]),
      node('Badge', 'two', children: [text('a', 'a'), text('b', 'b')]),
    ]));

    expect(find.byType(Badge), findsNothing);
    expect(rect(tester, 'one').contains(rect(tester, 'deck').topLeft), isTrue);
    expect(rect(tester, 'one').right - rect(tester, 'deck').right, 8);
    expect(rect(tester, 'b').left, rect(tester, 'a').right);
    expect(background(tester, 'one'), const Color(0xFFE5E7EB));
  });

  testWidgets('a label with a child is a mark on that child, as before', (tester) async {
    await show(tester, node('Row', 'row', children: [
      node('Badge', 'badge', props: {'label': '3'}, children: [node('Icon', 'icon', props: {'name': 'home'})]),
    ]));

    expect(find.byType(Badge), findsOneWidget);
    expect(find.text('3'), findsOneWidget);
    expect(rect(tester, 'badge').size, rect(tester, 'icon').size);
  });

  testWidgets('a badge has the colour it names, in a light and in a dark theme', (tester) async {
    final row = node('Row', 'row', children: [
      node('Badge', 'green', props: {'label': 'Approved', 'color': 'green'}),
      node('Badge', 'plain', props: {'label': 'Draft'}),
      node('Badge', 'unknown', props: {'label': 'Other', 'color': 'no such colour'}),
    ]);

    await show(tester, row);
    expect(background(tester, 'green'), const Color(0xFFB9F8CF));
    expect(styleOf(tester, 'Approved').color, const Color(0xFF008236));
    expect(background(tester, 'plain'), const Color(0xFFE5E7EB));
    expect(background(tester, 'unknown'), const Color(0xFFE5E7EB));

    await tester.pumpWidget(const SizedBox());
    await show(tester, row, brightness: Brightness.dark);
    expect(background(tester, 'green'), const Color(0xFF016630));
    expect(styleOf(tester, 'Approved').color, const Color(0xFFB9F8CF));
  });

  testWidgets('a style changes the space, the background and the text', (tester) async {
    await show(tester, node('Row', 'row', children: [
      node('Badge', 'badge', props: {
        'label': 'New',
      }, style: {
        'padding': 'px-3 py-1',
        'backgroundColor': '#112233',
        'color': '#ffffff',
        'fontSize': 'text-xs',
      }),
    ]));

    expect(tester.getRect(find.text('New')).topLeft - rect(tester, 'badge').topLeft, const Offset(12, 4));
    expect(background(tester, 'badge'), const Color(0xFF112233));
    expect(styleOf(tester, 'New').color, const Color(0xFFFFFFFF));
    expect(styleOf(tester, 'New').fontSize, 12);
  });

  testWidgets('a pill is smaller', (tester) async {
    await show(tester, node('Row', 'row', children: [
      node('Badge', 'badge', props: {'label': 'Paid'}),
      node('Badge', 'pill', props: {'label': 'Paid', 'variant': 'pill'}),
    ]));

    expect(rect(tester, 'pill').width, lessThan(rect(tester, 'badge').width));
    expect(rect(tester, 'pill').height, lessThan(rect(tester, 'badge').height));
  });

  testWidgets('a badge keeps its size in a list, and its whole label on a narrow screen', (tester) async {
    await show(tester, node('ListView', 'list', children: [
      node('Badge', 'badge', props: {'label': 'Paid'}),
      node('Row', 'row', children: [
        text('A long text that goes on below', 'long'),
        node('Badge', 'beside', props: {'label': 'High Risk'}),
      ]),
      node('Badge', 'wide', props: {'label': 'A label that is wider than the whole screen can show'}),
    ]), width: 300);

    expect(tester.takeException(), isNull);
    final box = find.descendant(of: find.byKey(const ValueKey('badge')), matching: find.byType(DecoratedBox));
    expect(tester.getSize(box).width, tester.getSize(find.text('Paid')).width + 16);
    expect(rect(tester, 'long').height, greaterThan(20));
    expect(tester.getSize(find.text('High Risk')).height, 20);
    expect(tester.getSize(find.textContaining('wider')).height, greaterThan(20));
    expect(rect(tester, 'wide').right, lessThanOrEqualTo(300));
  });

  testWidgets('a badge shows its icon before its label, in the color of the text', (tester) async {
    final badge = node('Badge', 'badge', props: {'label': 'Balanced', 'color': 'green', 'iconName': 'check-circle'});
    await show(tester, node('Column', 'page', children: [badge]));
    final icon = find.byIcon(Icons.check_circle_outline);
    expect(tester.getSize(icon), const Size(14, 14));
    expect(tester.widget<Icon>(icon).color, styleOf(tester, 'Balanced').color);
    expect(tester.getRect(find.text('Balanced')).left - tester.getRect(icon).right, 4);
    expect(tester.getRect(icon).left - rect(tester, 'badge').left, 8);
  });

  testWidgets('a badge whose icon has an unknown name shows its label only', (tester) async {
    final badge = node('Badge', 'badge', props: {'label': 'Paid', 'iconName': 'no-such-icon'});
    await show(tester, node('Column', 'page', children: [badge]));
    expect(find.byType(Icon), findsNothing);
    expect(find.text('Paid'), findsOneWidget);
  });

  testWidgets('every icon name of the React runtime is an icon', (tester) async {
    final names = RegExp(r'^  "?([a-z0-9-]+)"?: \[', multiLine: true)
        .allMatches(File('../packages/core/src/components/iconPaths.ts').readAsStringSync())
        .map((match) => match[1]!)
        .toList();
    expect(names.length, greaterThan(150));
    await show(
      tester,
      node('Wrap', 'page', children: [
        for (final name in names) node('Icon', name, props: {'name': name}),
      ]),
    );
    final unknown = [
      for (final name in names)
        if (tester.widget<Icon>(find.byKey(ValueKey(name))).icon == Icons.help_outline) name,
    ];
    expect(unknown, ['question-circle']);
  });
}
