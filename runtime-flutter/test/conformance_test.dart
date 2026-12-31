import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart' hide ActionDispatcher;
import 'package:flutter_test/flutter_test.dart';
import 'package:uidl_flutter/uidl_flutter.dart';

void main() {
  group('Cross-Platform Conformance Suite (spec v1)', () {
    final casesDir = Directory('../conformance/cases');
    if (!casesDir.existsSync()) {
      fail('Conformance cases directory not found at ${casesDir.path}');
    }

    final List<Map<String, dynamic>> activeCases = [];

    for (final entity in casesDir.listSync(recursive: true)) {
      if (entity is File && entity.path.endsWith('.json')) {
        final content = entity.readAsStringSync();
        final json = jsonDecode(content) as Map<String, dynamic>;
        if (json['status'] == 'active') {
          activeCases.add(json);
        }
      }
    }

    group('expression', () {
      final exprCases = activeCases.where((c) => c['class'] == 'expression');
      for (final c in exprCases) {
        test('evaluates ${c['id']}', () {
          final context = c['context'] as Map<String, dynamic>? ?? {};
          final result = ExpressionEvaluator.evaluate(c['input'], context);
          expect(result, c['expected']);
        });
      }
    });

    group('condition', () {
      final condCases = activeCases.where((c) => c['class'] == 'condition');
      for (final c in condCases) {
        test('condition ${c['id']}', () {
          final context = c['context'] as Map<String, dynamic>? ?? {};
          final result = ExpressionEvaluator.evaluateCondition(c['input'], context);
          expect(result, c['expected']);
        });
      }
    });

    group('binding', () {
      final bindCases = activeCases.where((c) => c['class'] == 'binding');
      for (final c in bindCases) {
        test('resolves ${c['id']}', () {
          final context = c['context'] as Map<String, dynamic>? ?? {};
          final input = c['input'] as Map<String, dynamic>;
          final bindPath = input[r'$bind'] as String;
          final result = resolvePath(bindPath, context);
          expect(result, c['expected']);
        });
      }
    });

    group('action', () {
      final actionCases = activeCases.where((c) => c['class'] == 'action');
      for (final c in actionCases) {
        test('accepts ${c['id']}', () {
          final input = c['input'] as Map<String, dynamic>;
          final hasKnown = input.keys.any((k) => ActionDispatcher.knownActionKinds.contains(k));
          expect(hasKnown, c['expected']);
        });
      }
    });

    // The shared `action` cases ask a runtime to accept an action (conformance/README.md). This
    // one also runs each of them, with an event as input and handlers that record what a host
    // receives, so that a runtime reading other keys than the case holds cannot pass.
    group('action received by a host', () {
      const event = <String, dynamic>{'id': 'INV-1', 'value': 'Ada'};
      final expected = <String, ({List<Object?> calls, Map<String, dynamic> state})>{
        'api': (
          calls: [
            ['api', '/api/users', 'GET'],
          ],
          state: {},
        ),
        'command': (
          calls: [
            ['command', 'exportReport', {'format': 'pdf'}],
          ],
          state: {},
        ),
        'command-field-errors': (
          calls: [
            ['command', 'saveContact', {'email': 'ada@example.test'}],
          ],
          state: {
            'save': {'status': 'success', 'error': null, 'fields': <String, dynamic>{}},
          },
        ),
        'download-resolvable': (
          calls: [
            ['download', 'https://reports.example.com/invoice-march.xlsx', 'invoice-march.xlsx'],
          ],
          state: {'downloadStatus': 'success', 'downloadError': null},
        ),
        'mutate-resolvable': (
          calls: [
            ['mutate', {'operation': 'update', 'collection': 'invoices', 'id': 'INV-1', 'payload': event}],
          ],
          state: {},
        ),
        'navigate': (
          calls: [
            ['navigate', '/dashboard'],
          ],
          state: {},
        ),
        'query-target': (
          calls: [
            ['query', 'invoices', <String, dynamic>{}],
          ],
          state: {},
        ),
        // Its condition is outside the grammar of expressions.md, so it holds no value.
        'sequence-if': (calls: [], state: {}),
        'set-state': (
          calls: [],
          state: {
            'form': {'name': 'Ada'},
          },
        ),
        'show-dialog': (
          calls: [
            ['showDialog', 'Confirm', 'Are you sure?'],
          ],
          state: {},
        ),
        'show-snackbar': (
          calls: [
            ['showSnackbar', 'Operation completed'],
          ],
          state: {},
        ),
        // This runtime has no form validation yet: `validate` runs and does nothing.
        'validate': (calls: [], state: {}),
      };
      final actionCases = activeCases.where((c) => c['class'] == 'action').toList();

      test('expects something of every active action case', () {
        expect(expected.keys.toSet(), actionCases.map((c) => c['id']).toSet());
      });

      for (final c in actionCases) {
        test('runs ${c['id']}', () async {
          final calls = <Object?>[];
          final state = <String, dynamic>{};
          final dispatcher = ActionDispatcher(
            state: state,
            scope: <String, dynamic>{'state': state},
            onNavigate: (route, params) => calls.add(['navigate', route]),
            onSnackbar: (message) => calls.add(['showSnackbar', message]),
            onMutationRequest: (request) async => calls.add(['mutate', request.toMap()]),
            onCommand: (name, payload) async => calls.add(['command', name, payload]),
            onDownload: (url, filename) async => calls.add(['download', url, filename]),
            onApi: (url, method, body, headers) async {
              calls.add(['api', url, method]);
              return <String, dynamic>{};
            },
            onQuery: (target, params) async {
              calls.add(['query', target, params]);
              return <Map<String, dynamic>>[];
            },
            onConfirm: (title, message, confirmLabel, cancelLabel) async {
              calls.add(['showDialog', title, message]);
              return true;
            },
          );

          await dispatcher.execute(c['input'], event);

          expect(calls, expected[c['id']]?.calls);
          expect(state, expected[c['id']]?.state);
        });
      }
    });

    group('action-exec', () {
      final execCases = activeCases.where((c) => c['class'] == 'action-exec');
      for (final c in execCases) {
        test('executes ${c['id']}', () async {
          final context = c['context'] as Map<String, dynamic>? ?? {};
          final rawState = context['state'];
          final initial = rawState is Map
              ? Map<String, dynamic>.from(rawState)
              : <String, dynamic>{};
          final dispatcher = ActionDispatcher(
            state: initial,
            scope: <String, dynamic>{'state': initial},
          );
          final expected = c['expected'] as Map<String, dynamic>;
          if (expected['ok'] == true) {
            await dispatcher.execute(c['input']);
          } else {
            await expectLater(
              dispatcher.execute(c['input']),
              throwsA(
                isA<UidlException>().having(
                  (error) => error.code,
                  'code',
                  expected['code'],
                ),
              ),
            );
          }
          expect(initial, expected['state']);
        });
      }
    });

    group('error', () {
      final errorCases = activeCases.where((c) => c['class'] == 'error');
      for (final c in errorCases) {
        test('rejects ${c['id']} with expected error', () async {
          final input = c['input'];
          if (c['id'] == 'unknown-action') {
            final dispatcher = ActionDispatcher(
              state: <String, dynamic>{},
              scope: <String, dynamic>{},
            );
            await expectLater(
              dispatcher.execute(input),
              throwsA(
                isA<UidlException>().having(
                  (error) => error.code,
                  'code',
                  c['expected'],
                ),
              ),
            );
            return;
          }
          expect(
            () => UidlParser.parse(input),
            throwsA(isA<UidlException>().having((error) => error.code, 'code', c['expected'])),
          );
        });
      }
    });

    group('render', () {
      final renderCases = activeCases.where((c) => c['class'] == 'render');
      for (final c in renderCases) {
        testWidgets('renders ${c['id']}', (tester) async {
          final doc = UidlDocument.fromJson(c['input'] as Map<String, dynamic>);
          await tester.pumpWidget(
            MaterialApp(
              home: Scaffold(
                body: UidlRenderer(document: doc),
              ),
            ),
          );
          expect(find.textContaining('Unknown widget'), findsNothing);
          if (c['id'] == 'text-column') {
            expect(find.text('hello'), findsOneWidget);
          }
        });

        final expected = c['expected'];
        if (expected is! List) continue;

        testWidgets('${c['id']} shows the expected nodes', (tester) async {
          final document = UidlDocumentState(
            document: UidlDocument.fromJson(c['input'] as Map<String, dynamic>),
          );
          addTearDown(document.dispose);
          final nodes = renderNodes(document.document, document.scope);
          expect(_shown(nodes, expected), expected);

          // The widgets are built for the same nodes, with the same props.
          final built = <List<dynamic>>[];
          final registry = ComponentRegistry();
          for (final type in _typesOf(nodes)) {
            registry.register(type, (context, node, props, children, onEvent) {
              built.add([node.id, props]);
              return Column(children: children);
            });
          }
          await tester.pumpWidget(
            MaterialApp(
              home: SingleChildScrollView(
                child: UidlRenderer(document: document.document, registry: registry),
              ),
            ),
          );
          expect(built, _buildOrder(nodes));
        });
      }
    });

    group('event', () {
      final eventCases = activeCases.where((c) => c['class'] == 'event');
      for (final c in eventCases) {
        test('runs ${c['id']}', () async {
          final document = UidlDocumentState(
            document: UidlDocument.fromJson(c['input'] as Map<String, dynamic>),
          );
          addTearDown(document.dispose);
          for (final fired in (c['context'] as Map)['fire'] as List) {
            final {'node': String id, 'event': String event} = fired as Map<String, dynamic>;
            // The nodes are shown anew before each event, as a host does after a change.
            final node = _allOf(renderNodes(document.document, document.scope)).lastWhere((it) => it.id == id);
            try {
              await document.dispatcher.execute(node.events?[event]);
            } on UidlException {
              // An action that is refused stops there, and the case compares the state.
            }
          }
          final state = {...document.state}..remove(r'$data');
          expect(state, (c['expected'] as Map)['state']);
        });
      }
    });

    group('data', () {
      final dataCases = activeCases.where((c) => c['class'] == 'data');
      for (final c in dataCases) {
        test('resolves dataSource for ${c['id']}', () {
          final input = c['input'] as Map<String, dynamic>;
          final state = <String, dynamic>{};
          final data = <String, dynamic>{};
          DataSourceRunner.initializeDataSources(
            {input['key'] as String: input['config']},
            state,
            data,
          );
          if (c['expected'] == true) {
            expect(state.containsKey(r'$data'), isTrue);
          }
        });
      }
    });

    group('theme', () {
      // Theme token data shared with the reference runtime (generated by
      // `pnpm export:themes` from the TypeScript presets).
      final themesDir = Directory('../conformance/themes');
      if (!themesDir.existsSync()) {
        fail('Theme directory not found at ${themesDir.path}');
      }

      final themes = <String, ThemeTokens>{};
      ThemeTokens loadTheme(String name) {
        return themes.putIfAbsent(name, () {
          final file = File('${themesDir.path}/$name.json');
          if (!file.existsSync()) {
            fail('theme $name has no exported token data at ${file.path}');
          }
          return ThemeTokens.fromJson(
            jsonDecode(file.readAsStringSync()) as Map<String, dynamic>,
          );
        });
      }

      final themeCases = activeCases.where((c) => c['class'] == 'theme');
      for (final c in themeCases) {
        test('resolves ${c['id']}', () {
          final input = c['input'] as Map<String, dynamic>;
          final theme = loadTheme(input['theme'] as String);
          final ref = input['ref'] as String;
          final actual = ref.startsWith('{')
              ? ThemeTokenResolver.tokenRefToCssVar(ref)
              : ThemeTokenResolver.resolveToken(theme, ref);
          expect(actual, c['expected']);
        });
      }
    });
  });
}

/// [nodes] the way a case writes them, with the props that [expected] names.
List<Map<String, dynamic>> _shown(List<RenderedNode> nodes, List<dynamic> expected) {
  return [
    for (final (index, rendered) in nodes.indexed)
      () {
        final want = index < expected.length ? expected[index] as Map : const <String, dynamic>{};
        final props = want['props'];
        return {
          'id': rendered.node.id,
          'type': rendered.node.type,
          if (props is Map) 'props': {for (final name in props.keys) name: rendered.props[name]},
          if (rendered.children.isNotEmpty)
            'children': _shown(rendered.children, want['children'] as List? ?? const []),
        };
      }(),
  ];
}

Iterable<UidlNode> _allOf(List<RenderedNode> nodes) => [
      for (final rendered in nodes) ...[rendered.node, ..._allOf(rendered.children)],
    ];

Set<String> _typesOf(List<RenderedNode> nodes) => {
      for (final rendered in nodes) ...{rendered.node.type, ..._typesOf(rendered.children)},
    };

/// The id and props of [nodes], each one after the nodes inside it.
List<List<dynamic>> _buildOrder(List<RenderedNode> nodes) => [
      for (final rendered in nodes) ...[
        ..._buildOrder(rendered.children),
        [rendered.node.id, rendered.props],
      ],
    ];
