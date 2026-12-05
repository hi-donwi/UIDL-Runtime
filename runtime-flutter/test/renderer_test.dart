import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:uidl_flutter/uidl_flutter.dart';

void main() {
  group('UidlRenderer Widget Tests', () {
    testWidgets('renders basic widget tree with Text and Button', (tester) async {
      const doc = UidlDocument(
        version: '1.0.0',
        id: 'basic-screen',
        name: 'Basic Screen',
        root: UidlNode(
          id: 'root',
          type: 'Column',
          children: [
            UidlNode(
              id: 'title',
              type: 'Text',
              props: {'value': 'Welcome to UIDL Flutter'},
            ),
            UidlNode(
              id: 'btn',
              type: 'Button',
              props: {'label': 'Click Me'},
            ),
          ],
        ),
      );

      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: UidlRenderer(document: doc),
          ),
        ),
      );

      expect(find.text('Welcome to UIDL Flutter'), findsOneWidget);
      expect(find.text('Click Me'), findsOneWidget);
    });

    testWidgets('updates live state on button click action', (tester) async {
      const doc = UidlDocument(
        version: '1.0.0',
        id: 'counter-screen',
        name: 'Counter Screen',
        initialState: {'counter': 0},
        root: UidlNode(
          id: 'root',
          type: 'Column',
          children: [
            UidlNode(
              id: 'count_display',
              type: 'Text',
              props: {
                'value': {r'$bind': 'state.counter'},
              },
            ),
            UidlNode(
              id: 'inc_btn',
              type: 'Button',
              props: {'label': 'Increment'},
              events: {
                'onClick': {
                  'setState': {
                    'path': 'counter',
                    'value': {
                      'op': 'add',
                      'left': {r'$bind': 'state.counter'},
                      'right': {'literal': 1},
                    },
                  },
                },
              },
            ),
          ],
        ),
      );

      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: UidlRenderer(document: doc),
          ),
        ),
      );

      expect(find.text('0'), findsOneWidget);

      await tester.tap(find.text('Increment'));
      await tester.pumpAndSettle();

      expect(find.text('1'), findsOneWidget);

      await tester.tap(find.text('Increment'));
      await tester.pumpAndSettle();

      expect(find.text('2'), findsOneWidget);
    });

    testWidgets('respects visibility condition', (tester) async {
      const doc = UidlDocument(
        version: '1.0.0',
        id: 'visibility-screen',
        name: 'Visibility Screen',
        initialState: {'showSecret': false},
        root: UidlNode(
          id: 'root',
          type: 'Column',
          children: [
            UidlNode(
              id: 'public_text',
              type: 'Text',
              props: {'value': 'Public Info'},
            ),
            UidlNode(
              id: 'secret_text',
              type: 'Text',
              props: {'value': 'Top Secret'},
              visibility: UidlVisibility(
                condition: {r'$bind': 'state.showSecret'},
              ),
            ),
          ],
        ),
      );

      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: UidlRenderer(document: doc),
          ),
        ),
      );

      expect(find.text('Public Info'), findsOneWidget);
      expect(find.text('Top Secret'), findsNothing);
    });

    for (final type in ComponentRegistry.catalogWidgetTypes) {
      testWidgets('catalog type $type renders without unknown-widget fallback', (tester) async {
        final doc = UidlDocument(
          version: '1.0.0',
          id: 'catalog-$type',
          name: type,
          root: UidlNode(
            id: 'root',
            type: 'Column',
            children: [
              UidlNode(
                id: 'under_test',
                type: type,
                props: {
                  'value': 0,
                  'label': type,
                  'src': '',
                },
              ),
            ],
          ),
        );

        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: UidlRenderer(document: doc),
            ),
          ),
        );

        expect(find.textContaining('Unknown widget'), findsNothing);
        expect(ComponentRegistry().registeredTypes, contains(type));
      });
    }
  });

  group('data and overlay fidelity', () {
    testWidgets('DataTable paints column labels and row cells', (tester) async {
      const doc = UidlDocument(
        version: '1.0.0',
        id: 'table-screen',
        name: 'Table',
        root: UidlNode(
          id: 'table',
          type: 'DataTable',
          props: {
            'columns': [
              {'key': 'name', 'label': 'Name'},
              {'key': 'qty', 'label': 'Qty'},
            ],
            'rows': [
              {'name': 'Nails', 'qty': 12},
            ],
          },
        ),
      );

      await tester.pumpWidget(const MaterialApp(home: Scaffold(body: UidlRenderer(document: doc))));
      expect(find.text('Name'), findsOneWidget);
      expect(find.text('Qty'), findsOneWidget);
      expect(find.text('Nails'), findsOneWidget);
      expect(find.text('12'), findsOneWidget);
    });

    testWidgets('Chart paints x labels from rows', (tester) async {
      const doc = UidlDocument(
        version: '1.0.0',
        id: 'chart-screen',
        name: 'Chart',
        root: UidlNode(
          id: 'chart',
          type: 'Chart',
          props: {
            'title': 'Sales',
            'xKey': 'month',
            'yKey': 'value',
            'rows': [
              {'month': 'Apr', 'value': 10},
              {'month': 'May', 'value': 20},
            ],
          },
        ),
      );

      await tester.pumpWidget(const MaterialApp(home: Scaffold(body: UidlRenderer(document: doc))));
      expect(find.text('Sales'), findsOneWidget);
      expect(find.text('Apr'), findsOneWidget);
      expect(find.text('May'), findsOneWidget);
    });

    testWidgets('Dialog shows title when open', (tester) async {
      const doc = UidlDocument(
        version: '1.0.0',
        id: 'dialog-screen',
        name: 'Dialog',
        root: UidlNode(
          id: 'dlg',
          type: 'Dialog',
          props: {'open': true, 'title': 'Confirm', 'content': 'Delete this row?'},
        ),
      );

      await tester.pumpWidget(const MaterialApp(home: Scaffold(body: UidlRenderer(document: doc))));
      expect(find.text('Confirm'), findsOneWidget);
      expect(find.text('Delete this row?'), findsOneWidget);
    });

    testWidgets('QRCode and Barcode show the encoded value', (tester) async {
      const doc = UidlDocument(
        version: '1.0.0',
        id: 'codes-screen',
        name: 'Codes',
        root: UidlNode(
          id: 'root',
          type: 'Column',
          children: [
            UidlNode(id: 'qr', type: 'QRCode', props: {'value': 'INV-1'}),
            UidlNode(id: 'bc', type: 'Barcode', props: {'value': '1234567890'}),
            UidlNode(id: 'dm', type: 'DataMatrix', props: {'value': 'DM-9'}),
          ],
        ),
      );

      await tester.pumpWidget(const MaterialApp(home: Scaffold(body: UidlRenderer(document: doc))));
      expect(find.text('INV-1'), findsOneWidget);
      expect(find.text('1234567890'), findsOneWidget);
      expect(find.text('DM-9'), findsOneWidget);
    });

    testWidgets('KanbanBoard shows column titles and card titles', (tester) async {
      const doc = UidlDocument(
        version: '1.0.0',
        id: 'kanban-screen',
        name: 'Kanban',
        root: UidlNode(
          id: 'board',
          type: 'KanbanBoard',
          props: {
            'title': 'Pipeline',
            'columns': [
              {'id': 'todo', 'title': 'Todo'},
              {'id': 'doing', 'title': 'Doing'},
            ],
            'rows': [
              {'columnId': 'todo', 'title': 'Fix login'},
            ],
          },
        ),
      );

      await tester.pumpWidget(const MaterialApp(home: Scaffold(body: UidlRenderer(document: doc))));
      expect(find.text('Pipeline'), findsOneWidget);
      expect(find.text('Todo'), findsOneWidget);
      expect(find.text('Doing'), findsOneWidget);
      expect(find.text('Fix login'), findsOneWidget);
    });

    testWidgets('TreeView shows nested item titles', (tester) async {
      const doc = UidlDocument(
        version: '1.0.0',
        id: 'tree-screen',
        name: 'Tree',
        root: UidlNode(
          id: 'tree',
          type: 'TreeView',
          props: {
            'title': 'Accounts',
            'items': [
              {
                'id': 'root-a',
                'title': 'Assets',
                'children': [
                  {'id': 'cash', 'title': 'Cash'},
                ],
              },
            ],
          },
        ),
      );

      await tester.pumpWidget(const MaterialApp(home: Scaffold(body: UidlRenderer(document: doc))));
      expect(find.text('Accounts'), findsOneWidget);
      expect(find.text('Assets'), findsOneWidget);
      expect(find.text('Cash'), findsOneWidget);
    });

    testWidgets('Card and Chip render with click handling', (tester) async {
      String? executedCommand;
      const doc = UidlDocument(
        version: '1.0.0',
        id: 'card-chip-screen',
        name: 'Cards and Chips',
        root: UidlNode(
          id: 'root',
          type: 'Column',
          children: [
            UidlNode(
              id: 'card_1',
              type: 'Card',
              props: {
                'payload': 'card_clicked',
              },
              events: {
                'onClick': {
                  'command': {'name': 'select_card'},
                },
              },
              children: [
                UidlNode(
                  id: 'card_text',
                  type: 'Text',
                  props: {'value': 'Card Title'},
                ),
              ],
            ),
            UidlNode(
              id: 'chip_1',
              type: 'Chip',
              props: {
                'label': 'Discount',
                'value': 'chip_val',
              },
              events: {
                'onClick': {
                  'command': {'name': 'select_chip'},
                },
              },
            ),
            UidlNode(
              id: 'btn_outline',
              type: 'Button',
              props: {
                'label': 'Outlined',
                'variant': 'outline',
              },
            ),
          ],
        ),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: UidlRenderer(
              document: doc,
              onCommand: (command, params) async {
                executedCommand = command;
              },
            ),
          ),
        ),
      );

      expect(find.text('Card Title'), findsOneWidget);
      expect(find.text('Discount'), findsOneWidget);
      expect(find.text('Outlined'), findsOneWidget);

      await tester.tap(find.text('Card Title'));
      await tester.pump();
      expect(executedCommand, 'select_card');

      await tester.tap(find.text('Discount'));
      await tester.pump();
      expect(executedCommand, 'select_chip');
    });

    testWidgets('Button variants map to Material buttons, and children replace the label', (tester) async {
      const doc = UidlDocument(
        version: '1.0.0',
        id: 'button-variants',
        name: 'Button variants',
        root: UidlNode(
          id: 'root',
          type: 'Column',
          children: [
            UidlNode(id: 'b_outline', type: 'Button', props: {'label': 'Outline', 'variant': 'outline'}),
            UidlNode(id: 'b_text', type: 'Button', props: {'label': 'Plain', 'variant': 'text'}),
            UidlNode(id: 'b_tonal', type: 'Button', props: {'label': 'Tonal', 'variant': 'tonal'}),
            UidlNode(id: 'b_primary', type: 'Button', props: {'label': 'Primary', 'variant': 'primary'}),
            UidlNode(
              id: 'b_children',
              type: 'Button',
              children: [
                UidlNode(id: 'b_child', type: 'Text', props: {'value': 'From child'}),
              ],
            ),
          ],
        ),
      );

      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: UidlRenderer(document: doc),
          ),
        ),
      );

      expect(find.widgetWithText(OutlinedButton, 'Outline'), findsOneWidget);
      expect(find.widgetWithText(TextButton, 'Plain'), findsOneWidget);
      expect(find.widgetWithText(FilledButton, 'Tonal'), findsOneWidget);
      expect(find.widgetWithText(FilledButton, 'Primary'), findsOneWidget);
      expect(find.widgetWithText(FilledButton, 'From child'), findsOneWidget);
      expect(find.text('Button'), findsNothing);
    });

    testWidgets('Container draws its size, border and radius, and handles onClick', (tester) async {
      String? executedCommand;
      const doc = UidlDocument(
        version: '1.0.0',
        id: 'container-decoration',
        name: 'Container decoration',
        root: UidlNode(
          id: 'root',
          type: 'Column',
          children: [
            UidlNode(
              id: 'box',
              type: 'Container',
              props: {
                'width': 120,
                'height': 48,
                'backgroundColor': '#00FF00',
                'borderRadius': 8,
                'borderColor': '#FF0000',
                'borderWidth': 2,
              },
              events: {
                'onClick': {
                  'command': {'name': 'open_box'},
                },
              },
              children: [
                UidlNode(id: 'box_text', type: 'Text', props: {'value': 'Box'}),
              ],
            ),
          ],
        ),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: UidlRenderer(
              document: doc,
              onCommand: (command, params) async {
                executedCommand = command;
              },
            ),
          ),
        ),
      );

      final container = tester.widget<Container>(
        find.byWidgetPredicate((widget) => widget is Container && widget.key == const ValueKey('box')),
      );
      final decoration = container.decoration! as BoxDecoration;
      expect(container.constraints, const BoxConstraints.tightFor(width: 120, height: 48));
      expect(decoration.color, const Color(0xFF00FF00));
      expect(decoration.borderRadius, BorderRadius.circular(8));
      expect(decoration.border, Border.all(color: const Color(0xFFFF0000), width: 2));

      await tester.tap(find.text('Box'));
      await tester.pump();
      expect(executedCommand, 'open_box');
    });

    testWidgets('Panel takes its elevation and padding', (tester) async {
      const doc = UidlDocument(
        version: '1.0.0',
        id: 'panel-props',
        name: 'Panel props',
        root: UidlNode(
          id: 'root',
          type: 'Column',
          children: [
            UidlNode(
              id: 'panel',
              type: 'Panel',
              props: {'elevation': 3, 'padding': 16},
              children: [
                UidlNode(id: 'panel_text', type: 'Text', props: {'value': 'Inside'}),
              ],
            ),
          ],
        ),
      );

      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: UidlRenderer(document: doc),
          ),
        ),
      );

      final card = tester.widget<Card>(
        find.byWidgetPredicate((widget) => widget is Card && widget.key == const ValueKey('panel')),
      );
      expect(card.elevation, 3);
      expect(
        find.ancestor(
          of: find.text('Inside'),
          matching: find.byWidgetPredicate(
            (widget) => widget is Padding && widget.padding == const EdgeInsets.all(16),
          ),
        ),
        findsWidgets,
      );
    });
  });
}
