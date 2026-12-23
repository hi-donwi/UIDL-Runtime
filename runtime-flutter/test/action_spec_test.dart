import 'package:flutter_test/flutter_test.dart';
import 'package:uidl_flutter/uidl_flutter.dart';

/// The action configurations as `spec/schema/action.schema.json` names them, and what
/// `spec/semantics/actions.md` and `mutations.md` say a runtime does with them.
void main() {
  group('setState', () {
    test('a null value takes what the event produced', () async {
      final state = <String, dynamic>{};
      final dispatcher = ActionDispatcher(state: state, scope: {'state': state});

      await dispatcher.execute({
        'setState': {'path': 'name', 'value': null},
      }, 'Ada');

      expect(state['name'], 'Ada');
    });

    test('writes into an item of a list and leaves the document as it was', () async {
      const rows = [
        {'id': 'a'},
        {'id': 'b'},
      ];
      final state = <String, dynamic>{'rows': rows};
      final dispatcher = ActionDispatcher(state: state, scope: {'state': state});
      Future<void> write(String path) => dispatcher.execute({
        'setState': {'path': path, 'value': true},
      });

      await write('rows.1.done');
      await write('rows.2');

      expect(state['rows'], [
        {'id': 'a'},
        {'id': 'b', 'done': true},
        true,
      ]);
      expect(rows, hasLength(2));

      final before = {...state};
      for (final path in ['rows.name', 'rows.4', 'rows.-1', 'rows.01', 'rows.9.x']) {
        await expectLater(
          write(path),
          throwsA(isA<UidlException>().having((error) => error.code, 'code', UidlErrorCodes.invalidState)),
          reason: path,
        );
      }
      expect(state, before);
    });
  });

  group('command', () {
    test('leaves a key of the payload out when its binding leads to nothing', () async {
      final payloads = <Map<String, dynamic>>[];
      final dispatcher = ActionDispatcher(
        state: {},
        scope: {
          'state': {'note': null},
        },
        onCommand: (name, payload) async => payloads.add(payload),
      );

      await dispatcher.execute({
        'command': {
          'name': 'save',
          'payload': {
            'note': {r'$bind': 'state.note'},
            'other': {r'$bind': 'state.other'},
            'tags': [
              'a',
              {r'$bind': 'state.other'},
            ],
          },
        },
      });

      expect(payloads, [
        {
          'note': null,
          'tags': ['a', null],
        },
      ]);
    });

    test('writes status and result, then runs onSuccess with the result', () async {
      final state = <String, dynamic>{};
      final statuses = <dynamic>[];
      final dispatcher = ActionDispatcher(
        state: state,
        scope: {'state': state},
        onCommand: (name, payload) async {
          statuses.add(state['status']);
          return {'ticket': 'T-1'};
        },
      );

      await dispatcher.execute({
        'command': {
          'name': 'export',
          'statusPath': 'status',
          'resultPath': 'result',
          'errorPath': 'error',
          'onSuccess': {
            'setState': {'path': 'ticket', 'value': {r'$bind': 'event.ticket'}},
          },
        },
      });

      expect(statuses, ['loading']);
      expect(state['status'], 'success');
      expect(state['result'], {'ticket': 'T-1'});
      expect(state['error'], isNull);
      expect(state['ticket'], 'T-1');
    });

    test('reports a failure of the host and runs onError', () async {
      final state = <String, dynamic>{};
      final messages = <String>[];
      final dispatcher = ActionDispatcher(
        state: state,
        scope: {'state': state},
        onSnackbar: messages.add,
        onCommand: (name, payload) async => throw StateError('no printer'),
      );

      await dispatcher.execute({
        'command': {
          'name': 'print',
          'statusPath': 'status',
          'errorPath': 'error',
          'onError': {
            'setState': {'path': 'seen', 'value': {r'$bind': 'event.error'}},
          },
        },
      });

      expect(state['status'], 'error');
      expect(state['error'], contains('no printer'));
      expect(state['seen'], state['error']);
      expect(messages, [state['error']]);
    });

    test('without a handler is reported, never silent', () async {
      final state = <String, dynamic>{};
      final messages = <String>[];
      final dispatcher = ActionDispatcher(state: state, scope: {'state': state}, onSnackbar: messages.add);

      await dispatcher.execute({
        'command': {'name': 'print', 'statusPath': 'status'},
      });

      expect(state['status'], 'error');
      expect(messages, hasLength(1));
    });

    test('without a handler or any way to report, execute throws', () async {
      final dispatcher = ActionDispatcher(state: <String, dynamic>{}, scope: const {});

      await expectLater(
        dispatcher.execute({
          'command': {'name': 'print'},
        }),
        throwsA(isA<UidlException>()),
      );
    });

    test('refuses a state path into \$data before it writes or calls the host', () async {
      final state = <String, dynamic>{};
      var calls = 0;
      final dispatcher = ActionDispatcher(
        state: state,
        scope: {'state': state},
        onCommand: (name, payload) async => calls++,
      );

      await expectLater(
        dispatcher.execute({
          'command': {'name': 'export', 'statusPath': 'status', 'resultPath': r'$data.rows'},
        }),
        throwsA(isA<UidlException>().having((e) => e.code, 'code', UidlErrorCodes.invalidState)),
      );
      expect(state, isEmpty);
      expect(calls, 0);
    });
  });

  group('download', () {
    test('resolves its address against the event and writes the status', () async {
      final state = <String, dynamic>{};
      final downloads = <(String, String?)>[];
      final dispatcher = ActionDispatcher(
        state: state,
        scope: {'state': state},
        onDownload: (url, filename) async => downloads.add((url, filename)),
      );

      await dispatcher.execute({
        'download': {
          'url': {r'$bind': 'event.href'},
          'filename': {r'$bind': 'event.name'},
          'statusPath': 'state.downloadStatus',
          'errorPath': 'state.downloadError',
        },
      }, {'href': 'https://example.test/a.pdf', 'name': 'a.pdf'});

      expect(downloads, [('https://example.test/a.pdf', 'a.pdf')]);
      expect(state['downloadStatus'], 'success');
      expect(state['downloadError'], isNull);
    });
  });

  group('api', () {
    test('writes the response to dataSource', () async {
      final state = <String, dynamic>{};
      final dispatcher = ActionDispatcher(
        state: state,
        scope: {'state': state},
        onApi: (url, method, body, headers) async => {'users': 2},
      );

      await dispatcher.execute({
        'api': {'url': '/api/users', 'method': 'GET', 'dataSource': 'users'},
      });

      expect(state['users'], {'users': 2});
    });

    test('refuses a dataSource into \$data before it calls the host', () async {
      var calls = 0;
      final dispatcher = ActionDispatcher(
        state: <String, dynamic>{},
        scope: const {},
        onApi: (url, method, body, headers) async {
          calls++;
          return {};
        },
      );

      await expectLater(
        dispatcher.execute({
          'api': {'url': '/api/users', 'method': 'GET', 'dataSource': r'$data.users'},
        }),
        throwsA(isA<UidlException>().having((e) => e.code, 'code', UidlErrorCodes.invalidState)),
      );
      expect(calls, 0);
    });

    test('shows a failure of the host', () async {
      final messages = <String>[];
      final dispatcher = ActionDispatcher(
        state: <String, dynamic>{},
        scope: const {},
        onSnackbar: messages.add,
        onApi: (url, method, body, headers) async => throw StateError('offline'),
      );

      await dispatcher.execute({
        'api': {'url': '/api/users', 'method': 'GET'},
      });

      expect(messages.single, contains('offline'));
    });
  });

  group('showDialog and navigate', () {
    test('a dialog shows its content', () async {
      final shown = <(String, String)>[];
      final dispatcher = ActionDispatcher(
        state: <String, dynamic>{},
        scope: const {},
        onConfirm: (title, message, confirmLabel, cancelLabel) async {
          shown.add((title, message));
          return true;
        },
      );

      await dispatcher.execute({
        'showDialog': {'title': 'Confirm', 'content': 'Are you sure?'},
      });

      expect(shown, [('Confirm', 'Are you sure?')]);
    });

    test('navigate takes a route object and a route the event holds', () async {
      final routes = <(String, Map<String, dynamic>?)>[];
      final dispatcher = ActionDispatcher(
        state: <String, dynamic>{},
        scope: const {},
        onNavigate: (route, params) => routes.add((route, params)),
      );

      await dispatcher.execute({
        'navigate': {
          'route': {'name': 'invoice', 'params': {'id': 'INV-1'}},
        },
      });
      await dispatcher.execute({
        'navigate': {'route': {r'$bind': 'event.route'}},
      }, {'route': '/orders/7'});

      expect(routes.map((r) => r.$1), ['invoice', '/orders/7']);
      expect(routes.first.$2, {'id': 'INV-1'});
    });
  });
}
