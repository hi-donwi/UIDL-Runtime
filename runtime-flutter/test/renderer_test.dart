import 'dart:async';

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

  group('a form', () {
    const whileSaving = {
      r'$expr': {
        '==': [
          {'path': 'state.saving'},
          {'literal': 'loading'},
        ],
      },
    };
    const save = {
      'command': {
        'name': 'task.save',
        'payload': {
          'form': {
            r'$expr': {'path': 'state.form'},
          },
        },
        'statusPath': 'saving',
      },
    };

    UidlDocument formOf(
      List<UidlNode> buttons, {
      List<UidlNode> more = const [],
      List<UidlNode> outside = const [],
    }) =>
        UidlDocument(
          version: '1.0.0',
          id: 'task-form',
          name: 'Task',
          initialState: const {'form': <String, dynamic>{}},
          root: UidlNode(
            id: 'root',
            type: 'Column',
            children: [
              UidlNode(
                id: 'fields',
                type: 'Form',
                events: const {
                  'onSubmit': [save],
                },
                children: [
                  const UidlNode(
                    id: 'title',
                    type: 'TextField',
                    props: {
                      'value': {r'$bind': 'state.form.title'},
                    },
                    events: {
                      'onChange': [
                        {
                          'setState': {'path': 'state.form.title', 'value': null},
                        },
                      ],
                    },
                  ),
                  ...more,
                  UidlNode(id: 'buttons', type: 'Row', children: buttons),
                ],
              ),
              ...outside,
            ],
          ),
        );

    Future<void> show(
      WidgetTester tester,
      UidlDocument document,
      CommandHandler onCommand, {
      ComponentRegistry? registry,
    }) {
      return tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: UidlRenderer(document: document, onCommand: onCommand, registry: registry, onSnackbar: (_) {}),
          ),
        ),
      );
    }

    testWidgets('is sent by a submit button in it, with what was typed', (tester) async {
      final sent = <Object>[];
      const button = UidlNode(id: 'save', type: 'Button', props: {'label': 'Save', 'type': 'submit'});
      await show(tester, formOf([button]), (name, payload) async => sent.add([name, payload]));

      await tester.enterText(find.byType(TextField), 'Buy milk');
      await tester.tap(find.byKey(const ValueKey('save')));
      await tester.pump();

      expect(sent, [
        [
          'task.save',
          {
            'form': {'title': 'Buy milk'},
          },
        ],
      ]);
    });

    testWidgets('is not sent by another button, or by one outside of it', (tester) async {
      final sent = <String>[];
      await show(
        tester,
        formOf(
          const [UidlNode(id: 'plain', type: 'Button', props: {'label': 'Plain'})],
          outside: const [
            UidlNode(id: 'outside', type: 'Button', props: {'label': 'Outside', 'type': 'submit'}),
          ],
        ),
        (name, _) async => sent.add(name),
      );

      await tester.tap(find.text('Plain'));
      await tester.tap(find.text('Outside'));
      await tester.pump();

      expect(sent, isEmpty);
    });

    testWidgets('is sent after the onClick of its submit button', (tester) async {
      final sent = <String>[];
      const button = UidlNode(
        id: 'save',
        type: 'Button',
        props: {'label': 'Save', 'type': 'submit'},
        events: {
          'onClick': [
            {
              'command': {'name': 'click'},
            },
          ],
        },
      );
      await show(tester, formOf([button]), (name, _) async => sent.add(name));

      await tester.tap(find.text('Save'));
      await tester.pump();

      expect(sent, ['click', 'task.save']);
    });

    testWidgets('is not sent again while its button is disabled', (tester) async {
      final answers = <Completer<void>>[];
      const button = UidlNode(
        id: 'save',
        type: 'Button',
        props: {'label': 'Save', 'type': 'submit', 'disabled': whileSaving},
      );
      await show(tester, formOf([button]), (_, _) {
        answers.add(Completer<void>());
        return answers.last.future;
      });

      await tester.tap(find.text('Save'));
      await tester.pump();
      await tester.tap(find.text('Save'));
      await tester.pump();
      expect(answers, hasLength(1));

      answers.single.completeError(const ActionException('The title is taken'));
      await tester.pump();
      await tester.tap(find.text('Save'));
      await tester.pump();
      expect(answers, hasLength(2));
    });

    testWidgets('is sent by a button that the host registers itself', (tester) async {
      final sent = <String>[];
      final registry = ComponentRegistry()
        ..register(
          'Button',
          (_, node, props, _, _) => Builder(
            builder: (context) => IconButton(
              key: ValueKey(node.id),
              icon: const Icon(Icons.save),
              onPressed: () => UidlFormScope.maybeOf(context)?.submit(),
            ),
          ),
        );
      await show(
        tester,
        formOf(const [UidlNode(id: 'save', type: 'Button')]),
        (name, _) async => sent.add(name),
        registry: registry,
      );

      await tester.tap(find.byIcon(Icons.save));
      await tester.pump();

      expect(sent, ['task.save']);
    });

    group('and Enter in a text field', () {
      const saveButton = UidlNode(id: 'save', type: 'Button', props: {'label': 'Save', 'type': 'submit'});
      const notes = UidlNode(id: 'notes', type: 'TextField', props: {'label': 'Notes'});
      final desktop = TargetPlatformVariant.desktop();
      final phone = TargetPlatformVariant.mobile();

      Future<void> enter(WidgetTester tester, String id) async {
        await tester.showKeyboard(find.byKey(ValueKey(id)));
        await tester.testTextInput.receiveAction(TextInputAction.done);
        await tester.pump();
      }

      testWidgets('sends what was typed, after the onClick of the button', (tester) async {
        final sent = <Object>[];
        const button = UidlNode(
          id: 'save',
          type: 'Button',
          props: {'label': 'Save', 'type': 'submit'},
          events: {
            'onClick': [
              {
                'command': {'name': 'click'},
              },
            ],
          },
        );
        await show(tester, formOf([button]), (name, payload) async => sent.add([name, payload]));

        await tester.enterText(find.byType(TextField), 'Buy milk');
        await enter(tester, 'title');

        expect(sent, [
          ['click', isEmpty],
          [
            'task.save',
            {
              'form': {'title': 'Buy milk'},
            },
          ],
        ]);
      }, variant: TargetPlatformVariant.all());

      testWidgets('presses only the first submit button', (tester) async {
        final sent = <String>[];
        const other = UidlNode(id: 'other', type: 'Button', props: {'label': 'Other', 'type': 'submit'});
        await show(tester, formOf(const [saveButton, other]), (name, _) async => sent.add(name));

        await enter(tester, 'title');

        expect(sent, ['task.save']);
      });

      testWidgets('does nothing while the button is disabled', (tester) async {
        final answers = <Completer<void>>[];
        const button = UidlNode(
          id: 'save',
          type: 'Button',
          props: {'label': 'Save', 'type': 'submit', 'disabled': whileSaving},
        );
        await show(tester, formOf([button]), (_, _) {
          answers.add(Completer<void>());
          return answers.last.future;
        });

        await enter(tester, 'title');
        await enter(tester, 'title');
        expect(answers, hasLength(1));

        answers.single.complete();
        await tester.pump();
        await enter(tester, 'title');
        expect(answers, hasLength(2));
      });

      testWidgets('sends from every field on a computer', (tester) async {
        final sent = <String>[];
        await show(tester, formOf(const [saveButton], more: const [notes]), (name, _) async => sent.add(name));

        await enter(tester, 'title');
        await enter(tester, 'notes');

        expect(sent, ['task.save', 'task.save']);
      }, variant: desktop);

      testWidgets('sends from the last field on a phone, where the key of the others leaves them', (tester) async {
        final sent = <String>[];
        const fixed = UidlNode(id: 'fixed', type: 'TextField', props: {'label': 'Number', 'readOnly': true});
        const off = UidlNode(id: 'off', type: 'TextField', props: {'label': 'Owner', 'enabled': false});
        await show(tester, formOf(const [saveButton], more: const [notes, fixed, off]), (name, _) async => sent.add(name));

        await enter(tester, 'title');
        expect(sent, isEmpty);
        await enter(tester, 'notes');
        expect(sent, ['task.save']);
      }, variant: phone);

      testWidgets('sends a form without a button when it is the only field', (tester) async {
        final sent = <String>[];
        const lines = UidlNode(id: 'lines', type: 'Textarea', props: {'label': 'Lines'});
        await show(tester, formOf(const [], more: const [lines]), (name, _) async => sent.add(name));
        await enter(tester, 'title');
        expect(sent, ['task.save']);

        await show(tester, formOf(const [], more: const [notes]), (name, _) async => sent.add(name));
        await enter(tester, 'title');
        expect(sent, ['task.save']);
      }, variant: desktop);

      testWidgets('starts a new line in a Textarea', (tester) async {
        final sent = <String>[];
        const lines = UidlNode(id: 'lines', type: 'Textarea', props: {'label': 'Lines'});
        await show(tester, formOf(const [saveButton], more: const [lines]), (name, _) async => sent.add(name));

        await tester.showKeyboard(find.byKey(const ValueKey('lines')));
        await tester.testTextInput.receiveAction(TextInputAction.newline);
        await tester.pump();

        expect(sent, isEmpty);
        expect(tester.widget<TextField>(find.byType(TextField).last).onSubmitted, isNull);
      });

      testWidgets('does nothing outside of a form', (tester) async {
        final sent = <String>[];
        const outside = UidlNode(id: 'outside', type: 'TextField', props: {'label': 'Search'});
        await show(tester, formOf(const [saveButton], outside: const [outside]), (name, _) async => sent.add(name));

        await enter(tester, 'outside');

        expect(sent, isEmpty);
      });

      testWidgets('presses a button that the host registers itself', (tester) async {
        final sent = <String>[];
        final registry = ComponentRegistry()
          ..register(
            'Button',
            (_, node, props, _, _) => UidlSubmitButton(
              onClick: () => sent.add('click'),
              builder: (onPressed) => IconButton(icon: const Icon(Icons.save), onPressed: onPressed),
            ),
          );
        await show(
          tester,
          formOf(const [UidlNode(id: 'save', type: 'Button')], more: const [notes]),
          (name, _) async => sent.add(name),
          registry: registry,
        );

        await enter(tester, 'title');
        await tester.tap(find.byIcon(Icons.save));
        await tester.pump();

        expect(sent, ['click', 'task.save', 'click', 'task.save']);
      }, variant: desktop);
    });
  });

  group('the children of a', () {
    const fields = [
      UidlNode(id: 'text', type: 'Text', props: {'value': 'Section'}),
      UidlNode(id: 'title', type: 'TextField', props: {'label': 'Title'}),
      UidlNode(
        id: 'priority',
        type: 'Select',
        props: {
          'label': 'Priority',
          'options': [
            {'value': 'low', 'label': 'Low'},
          ],
        },
      ),
      UidlNode(id: 'done', type: 'Checkbox', props: {'label': 'Completed'}),
    ];

    Future<List<double>> lefts(WidgetTester tester, String type, [Map<String, dynamic> props = const {}]) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: UidlRenderer(
              document: UidlDocument(
                version: '1.0.0',
                id: 'fields',
                name: 'Fields',
                root: UidlNode(id: 'root', type: type, props: props, children: fields),
              ),
            ),
          ),
        ),
      );
      return [
        for (final id in ['text', 'title', 'priority', 'done']) tester.getTopLeft(find.byKey(ValueKey(id))).dx,
      ];
    }

    for (final type in ['Column', 'Container', 'Form', 'Panel']) {
      testWidgets('$type start at the same edge', (tester) async {
        final found = await lefts(tester, type);
        expect(found.toSet(), hasLength(1), reason: '$found');
      });
    }

    testWidgets('Column stand where its crossAxisAlignment says', (tester) async {
      final centered = await lefts(tester, 'Column', {'crossAxisAlignment': 'center'});
      expect(centered[1], 0);
      expect(centered[0], greaterThan(300));

      final ended = await lefts(tester, 'Column', {'crossAxisAlignment': 'end'});
      expect(ended[0], greaterThan(centered[0]));
    });
  });

  group('the label of a field', () {
    Future<void> show(
      WidgetTester tester,
      List<UidlNode> fields, {
      String layout = 'Column',
      Map<String, dynamic> state = const {},
      ThemeData? theme,
    }) {
      return tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: UidlRenderer(
              document: UidlDocument(
                version: '1.0.0',
                id: 'fields',
                name: 'Fields',
                initialState: state,
                root: UidlNode(id: 'root', type: layout, children: fields),
              ),
              theme: theme,
            ),
          ),
        ),
      );
    }

    const options = [
      {'value': 'low', 'label': 'Low'},
      {'value': 'high', 'label': 'High'},
    ];

    testWidgets('is shown by a Checkbox, a Select, a RadioGroup and the text fields', (tester) async {
      await show(tester, const [
        UidlNode(id: 'a', type: 'Checkbox', props: {'label': 'Completed'}),
        UidlNode(id: 'b', type: 'Select', props: {'label': 'Priority', 'options': options}),
        UidlNode(id: 'c', type: 'RadioGroup', props: {'label': 'Size', 'options': options}),
        UidlNode(id: 'd', type: 'TextField', props: {'label': 'Title', 'placeholder': 'Buy milk'}),
        UidlNode(id: 'e', type: 'Textarea', props: {'label': 'Notes', 'placeholder': 'Anything else'}),
      ]);

      for (final label in ['Completed', 'Priority', 'Size', 'Title', 'Notes']) {
        expect(find.text(label), findsOneWidget, reason: label);
      }
      final fields = tester.widgetList<TextField>(find.byType(TextField)).map((field) => field.decoration!.hintText);
      expect(fields, ['Buy milk', 'Anything else']);
    });

    testWidgets('leaves no room when there is none', (tester) async {
      await show(tester, const [
        UidlNode(id: 'a', type: 'Checkbox', props: {'label': ''}),
        UidlNode(id: 'b', type: 'Select', props: {'options': options}),
        UidlNode(id: 'c', type: 'TextField', props: {'placeholder': 'Search'}),
      ]);

      expect(find.descendant(of: find.byType(UidlRenderer), matching: find.byType(Row)), findsOneWidget);
      expect(tester.getSize(find.byType(Checkbox)).width, 48);
      expect(tester.widget<TextField>(find.byType(TextField)).decoration!.labelText, 'Search');
    });

    testWidgets('turns its Checkbox on and off, once for each press', (tester) async {
      await show(
        tester,
        const [
          UidlNode(
            id: 'done',
            type: 'Checkbox',
            props: {
              'label': 'Completed',
              'checked': {r'$bind': 'state.done'},
            },
            events: {
              'onChange': [
                {
                  'setState': {'path': 'state.done', 'value': null},
                },
              ],
            },
          ),
        ],
        state: {'done': false},
      );
      bool? shown() => tester.widget<Checkbox>(find.byKey(const ValueKey('done'))).value;

      await tester.tap(find.text('Completed'));
      await tester.pumpAndSettle();
      expect(shown(), isTrue);
      await tester.tap(find.byType(Checkbox));
      await tester.pumpAndSettle();
      expect(shown(), isFalse);
    });

    testWidgets('is read out with its field', (tester) async {
      final semantics = tester.ensureSemantics();
      await show(tester, const [
        UidlNode(id: 'a', type: 'Checkbox', props: {'label': 'Completed', 'checked': true}),
        UidlNode(id: 'b', type: 'Select', props: {'label': 'Priority', 'value': 'high', 'options': options}),
      ]);

      expect(
        tester.getSemantics(find.text('Completed')),
        matchesSemantics(
          label: 'Completed',
          hasCheckedState: true,
          isChecked: true,
          hasEnabledState: true,
          isEnabled: true,
          isFocusable: true,
          hasTapAction: true,
          hasFocusAction: true,
        ),
      );
      expect(tester.getSemantics(find.text('Priority')).label, 'Priority\nHigh');
      semantics.dispose();
    });

    testWidgets('fits in a row and wraps when it is long', (tester) async {
      await show(tester, layout: 'Row', const [
        UidlNode(id: 'a', type: 'Checkbox', props: {'label': 'Completed'}),
        UidlNode(id: 'b', type: 'Select', props: {'label': 'Priority', 'options': options}),
      ]);
      expect(tester.takeException(), isNull);

      final long = 'I have read the terms and agree to them. ' * 8;
      await show(tester, [
        UidlNode(id: 'a', type: 'Checkbox', props: {'label': long}),
      ]);
      expect(tester.takeException(), isNull);
      expect(find.text(long), findsOneWidget);
    });

    testWidgets('has the colour of the theme the host gives', (tester) async {
      final theme = ThemeData.dark();
      await show(
        tester,
        const [
          UidlNode(id: 'b', type: 'Select', props: {'label': 'Priority', 'options': options}),
        ],
        theme: theme,
      );

      expect(tester.widget<Text>(find.text('Priority')).style!.color, theme.colorScheme.onSurfaceVariant);
    });
  });

  testWidgets('a Select shows its placeholder, and the rows of a lookup by their own keys', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: UidlRenderer(
            document: UidlDocument(
              version: '1.0.0',
              id: 'lookup',
              name: 'Lookup',
              initialState: {'customer': null},
              root: UidlNode(
                id: 'customer',
                type: 'Select',
                props: {
                  'placeholder': 'Choose a customer',
                  'optionValueKey': 'id',
                  'optionLabelKey': 'name',
                  'options': [
                    {'id': 'c-1', 'name': 'Ada'},
                    {'id': 'c-2', 'name': 'Grace'},
                  ],
                  'value': {r'$bind': 'state.customer'},
                },
                events: {
                  'onChange': [
                    {
                      'setState': {'path': 'state.customer', 'value': null},
                    },
                  ],
                },
              ),
            ),
          ),
        ),
      ),
    );
    expect(find.text('Choose a customer'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('customer')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Grace').last);
    await tester.pumpAndSettle();

    expect(tester.widget<DropdownButton<String>>(find.byKey(const ValueKey('customer'))).value, 'c-2');
  });

  testWidgets('a Checkbox and a Switch show checked, or value, and can be turned off again', (tester) async {
    for (final type in ['Checkbox', 'Switch']) {
      for (final name in ['checked', 'value']) {
        final changes = <Object?>[];
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: UidlRenderer(
                document: UidlDocument(
                  version: '1.0.0',
                  id: '$type-$name',
                  name: 'Toggle',
                  initialState: const {'done': false},
                  root: UidlNode(
                    id: 'toggle',
                    type: type,
                    props: {
                      name: const {r'$bind': 'state.done'},
                    },
                    events: const {
                      'onChange': [
                        {
                          'setState': {'path': 'state.done', 'value': null},
                        },
                        {
                          'command': {
                            'name': 'changed',
                            'payload': {
                              'done': {r'$bind': 'event'},
                            },
                          },
                        },
                      ],
                    },
                  ),
                ),
                onCommand: (_, payload) async => changes.add(payload['done']),
              ),
            ),
          ),
        );

        for (var i = 0; i < 3; i++) {
          await tester.tap(find.byKey(const ValueKey('toggle')));
          await tester.pumpAndSettle();
        }

        expect(changes, [true, false, true], reason: '$type with $name');
      }
    }
  });

  testWidgets('a Button that is not enabled does nothing', (tester) async {
    final sent = <String>[];
    const click = {
      'onClick': [
        {
          'command': {'name': 'click'},
        },
      ],
    };
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: UidlRenderer(
            document: const UidlDocument(
              version: '1.0.0',
              id: 'buttons',
              name: 'Buttons',
              root: UidlNode(
                id: 'root',
                type: 'Column',
                children: [
                  UidlNode(id: 'a', type: 'Button', props: {'label': 'A', 'disabled': true}, events: click),
                  UidlNode(id: 'b', type: 'Button', props: {'label': 'B', 'enabled': false}, events: click),
                  UidlNode(id: 'c', type: 'Button', props: {'label': 'C', 'disabled': false}, events: click),
                ],
              ),
            ),
            onCommand: (name, _) async => sent.add(name),
          ),
        ),
      ),
    );

    for (final label in ['A', 'B', 'C']) {
      await tester.tap(find.text(label));
    }
    await tester.pump();

    expect(sent, ['click']);
  });

  group('what a document shows', () {
    Future<void> show(
      WidgetTester tester,
      Map<String, dynamic> document, {
      int maxRenderedNodes = maxRenderedNodeCount,
    }) {
      return tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: UidlRenderer(
              document: UidlDocument.fromJson({
                'version': '1.0',
                'id': 'screen',
                'name': 'Screen',
                ...document,
              }),
              maxRenderedNodes: maxRenderedNodes,
            ),
          ),
        ),
      );
    }

    Map<String, dynamic> text(String id, dynamic value) => {
          'id': id,
          'type': 'Text',
          'props': {'value': value},
        };

    testWidgets('a row lays out the items of a repeat beside its other children', (tester) async {
      await show(tester, {
        'dataSources': {
          'people': [
            {'name': 'Ann'},
            {'name': 'Bo'},
          ],
        },
        'root': {
          'id': 'row',
          'type': 'Row',
          'children': [
            text('first', 'People:'),
            {
              ...text('person', {r'$bind': 'local.item.name'}),
              'repeat': {'dataSource': 'people'},
            },
          ],
        },
      });

      expect(tester.widget<Row>(find.bySubtype<Row>()).children, hasLength(3));
      expect(tester.getTopLeft(find.text('Ann')).dy, tester.getTopLeft(find.text('Bo')).dy);
    });

    testWidgets('a repeat inside a panel is laid out as a column', (tester) async {
      await show(tester, {
        'dataSources': {
          'people': [
            {'name': 'Ann'},
            {'name': 'Bo'},
          ],
        },
        'root': {
          'id': 'panel',
          'type': 'Container',
          'children': [
            {
              ...text('person', {r'$bind': 'local.item.name'}),
              'repeat': {'dataSource': 'people'},
            },
          ],
        },
      });

      expect(tester.getTopLeft(find.text('Ann')).dy, lessThan(tester.getTopLeft(find.text('Bo')).dy));
    });

    testWidgets('a stack places the items of a repeat itself', (tester) async {
      await show(tester, {
        'dataSources': {
          'marks': [
            {'name': 'A', 'left': 10},
            {'name': 'B', 'left': 200},
          ],
        },
        'root': {
          'id': 'map',
          'type': 'Stack',
          'children': [
            {
              'id': 'mark',
              'type': 'Positioned',
              'repeat': {'dataSource': 'marks'},
              'props': {
                'top': 20,
                'left': {r'$bind': 'local.item.left'},
              },
              'children': [
                text('name', {r'$bind': 'local.item.name'}),
              ],
            },
          ],
        },
      });

      final origin = tester.getTopLeft(find.byKey(const ValueKey('map')));
      expect(tester.getTopLeft(find.text('A')) - origin, const Offset(10, 20));
      expect(tester.getTopLeft(find.text('B')) - origin, const Offset(200, 20));
    });

    testWidgets('a repeat still reads the names of earlier versions', (tester) async {
      await show(tester, {
        'initialState': {'greeting': 'Hello'},
        'dataSources': {
          'people': [
            {'name': 'Ann'},
          ],
        },
        'root': {
          'id': 'list',
          'type': 'Column',
          'children': [
            text('greeting', {r'$bind': 'state.greeting'}),
            {
              'id': 'line',
              'type': 'Column',
              'repeat': {'dataSource': 'people', 'as': 'person', 'index': 'place'},
              'children': [
                text('name', {r'$bind': 'person.name'}),
                text('place', {r'$bind': 'place'}),
              ],
            },
          ],
        },
      });

      expect(find.text('Hello'), findsOneWidget);
      expect(find.text('Ann'), findsOneWidget);
      expect(find.text('0'), findsOneWidget);
    });

    testWidgets('a field keeps its state when a node before it appears', (tester) async {
      await show(tester, {
        'state': {'open': false},
        'root': {
          'id': 'form',
          'type': 'Column',
          'children': [
            {
              ...text('notice', 'Now open'),
              'visibility': {
                'condition': {r'$bind': 'state.open'},
              },
            },
            {
              'id': 'field',
              'type': 'TextField',
              'props': {
                'tooltip': 'Your name',
                'value': {r'$bind': 'state.name'},
              },
              'events': {
                'onChange': {
                  'setState': {'target': 'name', 'value': null},
                },
              },
            },
            {
              'id': 'toggle',
              'type': 'Button',
              'props': {'label': 'Open'},
              'events': {
                'onClick': {
                  'setState': {'target': 'open', 'value': true},
                },
              },
            },
          ],
        },
      });
      await tester.enterText(find.byType(TextField), 'Ann');
      final before = tester.state(find.byType(TextField));

      await tester.tap(find.text('Open'));
      await tester.pump();

      expect(find.text('Now open'), findsOneWidget);
      expect(find.text('Ann'), findsOneWidget);
      expect(tester.state(find.byType(TextField)), same(before));
    });

    testWidgets('an instance runs the action of its definition, or its own', (tester) async {
      Map<String, dynamic> press(String value) => {
            'onClick': {
              'setState': {'target': 'pressed', 'value': value},
            },
          };
      await show(tester, {
        'state': {'pressed': 'nothing'},
        'definitions': {
          'save': {
            'id': 'save',
            'type': 'Button',
            'props': {'label': 'Save'},
            'events': press('the definition'),
          },
        },
        'root': {
          'id': 'page',
          'type': 'Column',
          'children': [
            text('pressed', {r'$bind': 'state.pressed'}),
            {'id': 'one', 'type': 'Button', 'componentId': 'save'},
            {
              'id': 'two',
              'type': 'Button',
              'componentId': 'save',
              'props': {'label': 'Other'},
              'events': press('the instance'),
            },
          ],
        },
      });

      await tester.tap(find.text('Save'));
      await tester.pump();
      expect(find.text('the definition'), findsOneWidget);
      await tester.tap(find.text('Other'));
      await tester.pump();
      expect(find.text('the instance'), findsOneWidget);
    });

    testWidgets('a definition that is missing or contains itself is named in its place', (tester) async {
      await show(tester, {
        'definitions': {
          'loop': {
            'id': 'loop',
            'type': 'Column',
            'children': [
              {'id': 'again', 'type': 'Column', 'componentId': 'loop'},
            ],
          },
        },
        'root': {
          'id': 'page',
          'type': 'Column',
          'children': [
            {'id': 'a', 'type': 'Column', 'componentId': 'loop'},
            {'id': 'b', 'type': 'Column', 'componentId': 'gone'},
            text('after', 'Still here'),
          ],
        },
      });

      expect(find.text('[The definition "loop" contains itself]'), findsOneWidget);
      expect(find.text('[Unknown definition: gone]'), findsOneWidget);
      expect(find.text('Still here'), findsOneWidget);
    });

    testWidgets('a document over the limit of the host is refused', (tester) async {
      final document = {
        'root': {
          'id': 'page',
          'type': 'Column',
          'children': [text('a', 'a'), text('b', 'b')],
        },
      };

      await show(tester, document, maxRenderedNodes: 3);
      expect(find.text('b'), findsOneWidget);

      await show(tester, document, maxRenderedNodes: 2);
      expect(
        tester.takeException(),
        isA<UidlException>().having((e) => e.code, 'code', UidlErrorCodes.render),
      );
    });

    test('a repeat that gives more items than the limit is refused', () {
      final document = UidlDocument.fromJson({
        'version': '1.0',
        'id': 'screen',
        'name': 'Screen',
        'root': {
          'id': 'line',
          'type': 'Text',
          'repeat': {'dataSource': 'lines'},
        },
      });
      final scope = {
        'data': {'lines': List.filled(11, 'x')},
      };

      expect(renderNodes(document, scope, maxNodes: 11), hasLength(11));
      expect(() => renderNodes(document, scope, maxNodes: 10), throwsA(isA<UidlException>()));
    });
  });

  group('a host that passes something new', () {
    UidlDocument document({String id = 'screen', dynamic start = 0, String row = 'Ann'}) {
      return UidlDocument.fromJson({
        'version': '1.0',
        'id': id,
        'name': 'Screen',
        'state': {
          'form': {'count': start},
        },
        'dataSources': {
          'people': [
            {'name': row},
          ],
        },
        'root': {
          'id': 'page',
          'type': 'Column',
          'children': [
            for (final path in ['state.form.count', 'session.user', 'data.extra'])
              {
                'id': path,
                'type': 'Text',
                'props': {
                  'value': {r'$bind': path},
                },
              },
            {
              'id': 'person',
              'type': 'Text',
              'repeat': {'dataSource': 'people'},
              'props': {
                'value': {r'$bind': 'local.item.name'},
              },
            },
            {
              'id': 'count',
              'type': 'Button',
              'props': {'label': 'Count'},
              'events': {
                'onClick': {
                  'setState': {'target': 'form.count', 'value': 7},
                },
              },
            },
            {
              'id': 'go',
              'type': 'Button',
              'props': {'label': 'Go'},
              'events': {
                'onClick': {'navigate': '/next'},
              },
            },
          ],
        },
      });
    }

    Future<void> show(WidgetTester tester, UidlRenderer renderer) {
      return tester.pumpWidget(MaterialApp(home: Scaffold(body: renderer)));
    }

    Future<void> press(WidgetTester tester, String label) async {
      await tester.tap(find.text(label));
      await tester.pump();
    }

    testWidgets('keeps the state of the same document, also in an equal copy', (tester) async {
      final first = document();
      await show(tester, UidlRenderer(document: first));
      await press(tester, 'Count');
      expect(find.text('7'), findsOneWidget);
      expect(first.initialState, {
        'form': {'count': 0},
      });

      await show(tester, UidlRenderer(document: document()));
      expect(find.text('7'), findsOneWidget);
    });

    testWidgets('starts over for another id or other initial state', (tester) async {
      await show(tester, UidlRenderer(document: document()));
      await press(tester, 'Count');

      await show(tester, UidlRenderer(document: document(start: 3)));
      expect(find.text('3'), findsOneWidget);
      await press(tester, 'Count');

      await show(tester, UidlRenderer(document: document(id: 'other', start: 3)));
      expect(find.text('3'), findsOneWidget);
    });

    testWidgets('sees its new rows, data, session and handlers', (tester) async {
      final routes = <String>[];
      await show(
        tester,
        UidlRenderer(
          document: document(),
          session: const {'user': 'guest'},
          initialData: const {'extra': 'old'},
          onNavigate: (route, _) => routes.add('first $route'),
        ),
      );
      await press(tester, 'Count');

      await show(
        tester,
        UidlRenderer(
          document: document(row: 'Bo'),
          session: const {'user': 'ann'},
          initialData: const {'extra': 'new'},
          onNavigate: (route, _) => routes.add('second $route'),
        ),
      );
      await press(tester, 'Go');

      for (final shown in ['7', 'Bo', 'ann', 'new']) {
        expect(find.text(shown), findsOneWidget);
      }
      expect(routes, ['second /next']);
    });
  });

  group('DataTable pages', () {
    Future<void> show(WidgetTester tester, int count, [Map<String, dynamic> props = const {}]) {
      return tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: UidlRenderer(
              document: UidlDocument.fromJson({
                'version': '1.0',
                'id': 'screen',
                'name': 'Screen',
                'dataSources': {
                  'names': [
                    for (var i = 1; i <= count; i++) {'name': 'Row $i'},
                  ],
                },
                'root': {
                  'id': 'table',
                  'type': 'DataTable',
                  'props': {
                    'dataSource': 'names',
                    'columns': [
                      {'key': 'name', 'label': 'Name'},
                    ],
                    ...props,
                  },
                },
              }),
            ),
          ),
        ),
      );
    }

    int shownRows(WidgetTester tester) => tester.widget<DataTable>(find.byType(DataTable)).rows.length;

    Finder button(String tooltip) => find.widgetWithIcon(
          IconButton,
          tooltip == 'Next page' ? Icons.chevron_right : Icons.chevron_left,
        );

    testWidgets('builds one page of a long table', (tester) async {
      await show(tester, 20000);

      expect(shownRows(tester), 50);
      expect(find.text('1 - 50'), findsOneWidget);
      expect(find.text('1 / 400'), findsOneWidget);
      expect(tester.widget<IconButton>(button('Previous page')).onPressed, isNull);

      await tester.tap(button('Next page'));
      await tester.pump();
      expect(find.text('51 - 100'), findsOneWidget);
      expect(find.text('Row 51'), findsOneWidget);
      expect(find.text('Row 50'), findsNothing);
    });

    testWidgets('starts again at the first page with another size', (tester) async {
      await show(tester, 120, {
        'pageSizes': [10, 100, 500, -1],
      });
      await tester.tap(button('Next page'));
      await tester.pump();
      expect(find.text('500'), findsNothing);

      await tester.tap(find.text('100'));
      await tester.pump();
      expect(find.text('1 - 100'), findsOneWidget);
      expect(shownRows(tester), 100);

      await tester.tap(find.text('All'));
      await tester.pump();
      expect(find.text('1 - 120'), findsOneWidget);
      expect(find.text('1 / 1'), findsOneWidget);
      expect(shownRows(tester), 120);
    });

    testWidgets('goes to the last page that is left when rows are removed', (tester) async {
      await show(tester, 120);
      await tester.tap(button('Next page'));
      await tester.pump();
      await tester.tap(button('Next page'));
      await tester.pump();
      expect(find.text('101 - 120'), findsOneWidget);
      expect(tester.widget<IconButton>(button('Next page')).onPressed, isNull);

      await show(tester, 60);
      expect(find.text('51 - 60'), findsOneWidget);
    });

    testWidgets('has no controls for a short table, or without paginate', (tester) async {
      await show(tester, 49);
      expect(shownRows(tester), 49);
      expect(find.byType(IconButton), findsNothing);

      await show(tester, 80, {'paginate': false});
      expect(shownRows(tester), 80);
      expect(find.byType(IconButton), findsNothing);
    });

    testWidgets('says when it has no rows', (tester) async {
      await show(tester, 0);
      expect(find.text('Name'), findsOneWidget);
      expect(find.text('No entries found'), findsOneWidget);

      await show(tester, 0, {'emptyMessage': 'Nothing yet'});
      expect(find.text('Nothing yet'), findsOneWidget);
    });
  });
}
