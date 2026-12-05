import 'package:flutter/material.dart' hide ActionDispatcher;
import 'package:flutter_test/flutter_test.dart';
import 'package:uidl_flutter/uidl_flutter.dart';

/// `mutate` and `query` as the spec names them (`actions.md`, `mutations.md`, `queries.md`).
void main() {
  group('mutate', () {
    test('passes the host a request resolved against the event, and reports its success', () async {
      final state = <String, dynamic>{};
      final requests = <MutationRequest>[];
      final dispatcher = ActionDispatcher(
        state: state,
        scope: {'state': state},
        onMutationRequest: (request) async {
          requests.add(request);
          return {'version': 3};
        },
      );

      await dispatcher.execute({
        'mutate': {
          'operation': 'update',
          'collection': 'invoices',
          'id': {r'$bind': 'event.id'},
          'payload': {r'$bind': 'event'},
          'statusPath': 'save.status',
          'resultPath': 'save.result',
          'onSuccess': {
            'setState': {'path': 'save.version', 'value': {r'$bind': 'event.version'}},
          },
        },
      }, {'id': 'INV-1', 'total': 5});

      expect(requests.single.toMap(), {
        'operation': 'update',
        'collection': 'invoices',
        'id': 'INV-1',
        'payload': {'id': 'INV-1', 'total': 5},
      });
      expect(state['save'], {
        'status': 'success',
        'result': {'version': 3},
        'version': 3,
      });
    });

    test('is not passed to a handler that reads only the mutation and payload shape', () async {
      final state = <String, dynamic>{};
      final messages = <String>[];
      var calls = 0;
      final dispatcher = ActionDispatcher(
        state: state,
        scope: {'state': state},
        onSnackbar: messages.add,
        onMutate: (mutation, payload) async => calls++,
      );

      await dispatcher.execute({
        'mutate': {'operation': 'delete', 'collection': 'invoices', 'id': 'INV-1', 'statusPath': 'status'},
      });

      expect(calls, 0);
      expect(state['status'], 'error');
      expect(messages.single, contains('onMutationRequest'));
    });

    test('refuses an update without an id', () async {
      final state = <String, dynamic>{};
      var calls = 0;
      final dispatcher = ActionDispatcher(
        state: state,
        scope: {'state': state},
        onMutationRequest: (request) async => calls++,
      );

      await dispatcher.execute({
        'mutate': {'operation': 'update', 'collection': 'invoices', 'errorPath': 'error'},
      });

      expect(calls, 0);
      expect(state['error'], '"mutate.update" requires an id');
    });

    test('writes the message and the field messages of a rejected write, and runs onError', () async {
      final state = <String, dynamic>{};
      final dispatcher = ActionDispatcher(
        state: state,
        scope: {'state': state},
        onMutationRequest: (request) async =>
            throw const ActionException('Check the form', code: 'VALIDATION', fields: {'total': 'Too low'}),
      );

      await dispatcher.execute({
        'mutate': {
          'operation': 'create',
          'collection': 'invoices',
          'statusPath': 'status',
          'errorPath': 'error',
          'fieldErrorsPath': 'fields',
          'onError': {
            'setState': {'path': 'code', 'value': {r'$bind': 'event.code'}},
          },
        },
      });

      expect(state, {
        'status': 'error',
        'error': 'Check the form',
        'fields': {'total': 'Too low'},
        'code': 'VALIDATION',
      });
    });

    test('still passes the mutation and payload shape to onMutate', () async {
      final calls = <(String, Map<String, dynamic>)>[];
      final dispatcher = ActionDispatcher(
        state: <String, dynamic>{},
        scope: const {},
        onMutate: (mutation, payload) async => calls.add((mutation, payload)),
      );

      await dispatcher.execute({
        'mutate': {'mutation': 'saveInvoice', 'payload': {'total': 5}},
      });

      expect(calls.single.$1, 'saveInvoice');
      expect(calls.single.$2, {'total': 5});
    });
  });

  group('query', () {
    const sources = <String, dynamic>{
      'invoices': {
        r'$query': {
          'collection': 'Invoice',
          'filters': [
            {'field': 'status', 'op': 'eq', 'value': {r'$bind': 'state.filter'}},
          ],
        },
      },
    };

    UidlRenderContext contextWith({
      required QueryHandler onQuery,
      SnackbarHandler? onSnackbar,
    }) =>
        UidlRenderContext.fromDocument(
          UidlDocument.fromJson({
            'version': '1.0.0',
            'id': 'list',
            'name': 'List',
            'initialState': {'filter': 'open'},
            'dataSources': sources,
            'root': {'id': 'root', 'type': 'Column'},
          }),
          onQuery: onQuery,
          onSnackbar: onSnackbar,
        );

    test('runs the declared source with its query and writes its lifetime and rows', () async {
      final seen = <(String, Map<String, dynamic>)>[];
      final statuses = <dynamic>[];
      late final UidlRenderContext context;
      context = contextWith(onQuery: (target, params) async {
        seen.add((target, params));
        statuses.add(context.state[r'$data']['invoices']['status']);
        return [
          {'id': 'INV-1'},
        ];
      });

      await context.dispatcher.execute({
        'query': {
          'target': 'invoices',
          'onSuccess': {
            'setState': {'path': 'first', 'value': {r'$bind': 'event.0.id'}},
          },
        },
      });

      expect(seen.single.$1, 'invoices');
      expect(seen.single.$2, {
        'collection': 'Invoice',
        'filters': [
          {'field': 'status', 'op': 'eq', 'value': 'open'},
        ],
      });
      expect(statuses, ['loading']);
      expect(context.state[r'$data']['invoices'], {
        'status': 'success',
        'rows': [
          {'id': 'INV-1'},
        ],
        'total': 1,
        'error': null,
      });
      expect(context.data['invoices'], [
        {'id': 'INV-1'},
      ]);
      expect(context.state['first'], 'INV-1');
    });

    test('refuses a target the document does not declare', () async {
      final messages = <String>[];
      var calls = 0;
      final context = contextWith(
        onSnackbar: messages.add,
        onQuery: (target, params) async {
          calls++;
          return [];
        },
      );

      await context.dispatcher.execute({
        'query': {'target': 'orders'},
      });

      expect(calls, 0);
      expect(messages.single, contains('orders'));
    });

    test('writes a failure into the lifetime and runs onError', () async {
      final context = contextWith(onQuery: (target, params) async => throw const ActionException('offline'));

      await context.dispatcher.execute({
        'query': {
          'target': 'invoices',
          'onError': {
            'setState': {'path': 'failed', 'value': {r'$bind': 'event.target'}},
          },
        },
      });

      expect(context.state[r'$data']['invoices']['status'], 'error');
      expect(context.state[r'$data']['invoices']['error'], {'message': 'offline'});
      expect(context.state['failed'], 'invoices');
    });

    test('still runs a query that carries its own params and result path', () async {
      final context = contextWith(onQuery: (target, params) async => [
            {'q': params['q']},
          ]);

      await context.dispatcher.execute({
        'query': {'target': 'search', 'params': {'q': 'x'}, 'resultPath': 'found'},
      });

      expect(context.state['found'], [
        {'q': 'x'},
      ]);
    });
  });

  testWidgets('a mounted document reaches onMutationRequest and its declared sources', (tester) async {
    final requests = <MutationRequest>[];
    final targets = <String>[];
    final document = UidlDocument.fromJson({
      'version': '1.0.0',
      'id': 'actions',
      'name': 'Actions',
      'dataSources': {
        'invoices': {r'$query': {'collection': 'Invoice'}},
      },
      'root': {
        'id': 'root',
        'type': 'Column',
        'children': [
          {
            'id': 'create',
            'type': 'Button',
            'props': {'label': 'Create'},
            'events': {
              'onClick': [
                {
                  'mutate': {'operation': 'create', 'collection': 'invoices'},
                },
                {
                  'query': {'target': 'invoices'},
                },
              ],
            },
          },
          {'id': 'status', 'type': 'Text', 'props': {'value': {r'$bind': r'state.$data.invoices.status'}}},
        ],
      },
    });

    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: UidlRenderer(
          document: document,
          onMutationRequest: (request) async => requests.add(request),
          onQuery: (target, params) async {
            targets.add(target);
            return [];
          },
        ),
      ),
    ));
    await tester.tap(find.text('Create'));
    await tester.pumpAndSettle();

    expect(requests.single.collection, 'invoices');
    expect(targets, ['invoices']);
    expect(find.text('success'), findsOneWidget);
  });
}
