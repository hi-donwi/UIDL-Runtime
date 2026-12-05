import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:uidl_flutter/uidl_flutter.dart';

/// `Spacer` takes the free space of a Row or Column, and keeps a size the document gives it.
void main() {
  group('Spacer', () {
    Future<double> gapBetween(
      WidgetTester tester,
      Map<String, dynamic>? spacerStyle, {
      Map<String, dynamic>? props,
    }) async {
      final document = UidlDocument.fromJson({
        'version': '1.0.0',
        'id': 'signature',
        'name': 'Signature',
        'root': {
          'id': 'block',
          'type': 'Column',
          'children': [
            {'id': 'above', 'type': 'Text', 'props': {'value': 'Signed by'}},
            {'id': 'space', 'type': 'Spacer', 'style': ?spacerStyle, 'props': ?props},
            {'id': 'below', 'type': 'Text', 'props': {'value': 'A. Signer'}},
          ],
        },
      });
      // A scroll view leaves the height unbounded, where a flexible space cannot lay out.
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: SingleChildScrollView(child: UidlRenderer(document: document))),
      ));
      return tester.getTopLeft(find.text('A. Signer')).dy - tester.getBottomLeft(find.text('Signed by')).dy;
    }

    testWidgets('keeps a height the document gives it', (tester) async {
      expect(await gapBetween(tester, {'height': 'h-14'}), 56);
    });

    testWidgets('reads a number of pixels as well', (tester) async {
      expect(await gapBetween(tester, {'height': 24}), 24);
    });

    testWidgets('reads a size from its props, as the documents of this runtime write it', (tester) async {
      expect(await gapBetween(tester, null, props: {'height': 14}), 14);
    });

    testWidgets('without a size takes the free space', (tester) async {
      final document = UidlDocument.fromJson({
        'version': '1.0.0',
        'id': 'ends',
        'name': 'Ends',
        'root': {
          'id': 'row',
          'type': 'Row',
          'children': [
            {'id': 'left', 'type': 'Text', 'props': {'value': 'left'}},
            {'id': 'space', 'type': 'Spacer'},
            {'id': 'right', 'type': 'Text', 'props': {'value': 'right'}},
          ],
        },
      });
      await tester.pumpWidget(MaterialApp(home: Scaffold(body: UidlRenderer(document: document))));

      expect(tester.getTopRight(find.text('right')).dx, 800);
    });
  });

  for (final name in ['dashboard', 'login_form']) {
    testWidgets('the $name example lays out, with the spaces it sizes', (tester) async {
      final document = UidlParser.parse(File('example/$name.json').readAsStringSync());

      await tester.pumpWidget(MaterialApp(home: Scaffold(body: UidlRenderer(document: document))));

      expect(tester.takeException(), isNull);
    });
  }
}
