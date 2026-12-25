import 'package:flutter/material.dart' hide ActionDispatcher;
import 'package:flutter_test/flutter_test.dart';
import 'package:uidl_flutter/uidl_flutter.dart';

/// The parameters and the variants of a component, beside what `conformance/cases` asks for.
UidlDocumentState _document(
  Map<String, dynamic> definitions,
  Map<String, dynamic> root, {
  Map<String, dynamic> state = const {},
}) {
  final document = UidlDocumentState(
    document: UidlParser.parse(<String, dynamic>{
      'version': '1.0',
      'id': 'd',
      'name': 'd',
      'state': state,
      'definitions': definitions,
      'root': root,
    }),
  );
  addTearDown(document.dispose);
  return document;
}

List<RenderedNode> _shown(UidlDocumentState document) => renderNodes(document.document, document.scope);

/// A reference to the parameter [name].
Map<String, dynamic> _param(String name) => <String, dynamic>{r'$bind': 'param.$name'};

/// What an action writes into the state when [value] is the argument `x`.
Future<Map<String, dynamic>> _afterClick(
  Object action, {
  required Object? value,
  Map<String, dynamic> state = const {},
}) async {
  final document = _document(
    {
      'button': <String, dynamic>{
        'id': 'button',
        'type': 'Button',
        'params': <String, dynamic>{
          'x': <String, dynamic>{'type': 'object'},
        },
        'events': <String, dynamic>{'onClick': action},
      },
    },
    <String, dynamic>{
      'id': 'b',
      'type': 'Button',
      'componentId': 'button',
      'args': <String, dynamic>{'x': value},
    },
    state: state,
  );
  await document.dispatcher.execute(_shown(document).single.node.events!['onClick']);
  return document.state;
}

/// Definitions that each give the action they were given to the next one as [written].
Map<String, dynamic> _passingOn(int levels, Object written) {
  final params = <String, dynamic>{
    'x': <String, dynamic>{'type': 'action'},
  };
  return <String, dynamic>{
    for (var level = 0; level < levels; level++)
      'd$level': <String, dynamic>{
        'id': 'd',
        'type': 'Column',
        'params': params,
        'children': <dynamic>[
          <String, dynamic>{
            'id': 'n',
            'type': 'Column',
            'componentId': 'd${level + 1}',
            'args': <String, dynamic>{'x': written},
          },
        ],
      },
    'd$levels': <String, dynamic>{
      'id': 'd',
      'type': 'Button',
      'params': params,
      'events': <String, dynamic>{'onClick': _param('x')},
    },
  };
}

void main() {
  test('refuses actions that grow with every component', () {
    final root = <String, dynamic>{
      'id': 'r',
      'type': 'Column',
      'componentId': 'd0',
      'args': <String, dynamic>{
        'x': <String, dynamic>{
          'setState': <String, dynamic>{'path': 'n', 'value': 1},
        },
      },
    };
    for (final twice in <Object>[
      <dynamic>[_param('x'), _param('x')],
      <String, dynamic>{
        'if': <String, dynamic>{
          'condition': <String, dynamic>{'literal': true},
          'then': _param('x'),
          'else': _param('x'),
        },
      },
    ]) {
      expect(_shown(_document(_passingOn(4, twice), root)), hasLength(1));
      expect(
        () => _shown(_document(_passingOn(60, twice), root)),
        throwsA(isA<UidlException>().having((error) => error.code, 'code', UidlErrorCodes.render)),
      );
    }
  });

  test('gives each row its own arguments and variant', () {
    final document = _document(
      {
        'badge': <String, dynamic>{
          'id': 'badge',
          'type': 'Text',
          'params': <String, dynamic>{
            'tone': <String, dynamic>{'type': 'string', 'default': 'good'},
          },
          'variants': <String, dynamic>{
            'tone': <String, dynamic>{
              'bad': <String, dynamic>{
                'badge': <String, dynamic>{
                  'props': <String, dynamic>{'value': 'bad'},
                  'style': <String, dynamic>{'gap': 2},
                  'themeRef': 'danger',
                },
              },
            },
          },
          'props': <String, dynamic>{'value': 'good'},
          'style': <String, dynamic>{'padding': 1},
        },
      },
      <String, dynamic>{
        'id': 'b',
        'type': 'Text',
        'componentId': 'badge',
        'args': <String, dynamic>{
          'tone': <String, dynamic>{r'$bind': 'local.item'},
        },
        'repeat': <String, dynamic>{
          'dataSource': <dynamic>['bad', 'good', 'unknown', null],
        },
      },
    );
    final nodes = _shown(document);
    expect(nodes.map((it) => it.props['value']), ['bad', 'good', 'good', 'good']);
    expect(nodes.map((it) => it.node.themeRef), ['danger', null, null, null]);
    expect(nodes.first.node.style, {'padding': 1, 'gap': 2});
  });

  test('takes the name of a data source for a name, and never for a path', () {
    final definitions = <String, dynamic>{
      'list': <String, dynamic>{
        'id': 'list',
        'type': 'Column',
        'params': <String, dynamic>{
          'from': <String, dynamic>{'type': 'string'},
        },
        'children': <dynamic>[
          <String, dynamic>{
            'id': 'row',
            'type': 'Text',
            'repeat': <String, dynamic>{'dataSource': _param('from')},
          },
        ],
      },
    };
    for (final from in <Object>[
      'state.secret',
      <String, dynamic>{r'$bind': 'state.secret'},
    ]) {
      final document = _document(
        definitions,
        <String, dynamic>{
          'id': 'a',
          'type': 'Column',
          'componentId': 'list',
          'args': <String, dynamic>{
            'from': <String, dynamic>{r'$bind': 'state.from'},
          },
        },
        state: <String, dynamic>{
          'from': from,
          'secret': <dynamic>[1, 2],
        },
      );
      expect(_shown(document).single.children.map((it) => it.node.id), ['a__row']);
    }
  });

  test('writes data as data, also when it looks like a binding', () async {
    const data = <String, dynamic>{r'$bind': 'state.secret'};
    final state = await _afterClick(
      <String, dynamic>{
        'setState': <String, dynamic>{'path': 'out', 'value': _param('x')},
      },
      value: <String, dynamic>{r'$bind': 'state.data'},
      state: <String, dynamic>{'data': data, 'secret': 1},
    );
    expect(state['out'], data);
  });

  test('writes null for a parameter that holds nothing, and not the event', () async {
    final state = await _afterClick(
      <String, dynamic>{
        'setState': <String, dynamic>{'path': 'out', 'value': _param('x')},
      },
      value: null,
      state: <String, dynamic>{'out': 1},
    );
    expect(state['out'], isNull);
  });

  test('calls only an address that the document wrote', () async {
    for (final (value, called) in <(Object, List<String>)>[
      ('https://a.example', ['https://a.example']),
      (<String, dynamic>{r'$bind': 'state.url'}, []),
    ]) {
      final document = _document(
        {
          'button': <String, dynamic>{
            'id': 'button',
            'type': 'Button',
            'params': <String, dynamic>{
              'x': <String, dynamic>{'type': 'string'},
            },
            'events': <String, dynamic>{
              'onClick': <String, dynamic>{
                'api': <String, dynamic>{'url': _param('x'), 'method': 'GET'},
              },
            },
          },
        },
        <String, dynamic>{
          'id': 'b',
          'type': 'Button',
          'componentId': 'button',
          'args': <String, dynamic>{'x': value},
        },
        state: <String, dynamic>{'url': 'https://b.example'},
      );
      final urls = <String>[];
      final dispatcher = ActionDispatcher(
        state: document.state,
        scope: document.scope,
        onSnackbar: (_) {},
        onApi: (url, method, body, headers) async {
          urls.add(url);
          return <String, dynamic>{};
        },
      );
      await dispatcher.execute(_shown(document).single.node.events!['onClick']);
      expect(urls, called);
    }
  });

  testWidgets('runs the action an instance gives', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: UidlRenderer(
            document: UidlParser.parse(<String, dynamic>{
              'version': '1.0',
              'id': 'd',
              'name': 'd',
              'state': <String, dynamic>{'label': 'Before'},
              'definitions': <String, dynamic>{
                'button': <String, dynamic>{
                  'id': 'button',
                  'type': 'Button',
                  'params': <String, dynamic>{
                    'label': <String, dynamic>{'type': 'string'},
                    'press': <String, dynamic>{'type': 'action'},
                  },
                  'props': <String, dynamic>{'label': _param('label')},
                  'events': <String, dynamic>{'onClick': _param('press')},
                },
              },
              'root': <String, dynamic>{
                'id': 'b',
                'type': 'Button',
                'componentId': 'button',
                'args': <String, dynamic>{
                  'label': <String, dynamic>{r'$bind': 'state.label'},
                  'press': <String, dynamic>{
                    'setState': <String, dynamic>{'path': 'label', 'value': 'After'},
                  },
                },
              },
            }),
          ),
        ),
      ),
    );
    await tester.tap(find.text('Before'));
    await tester.pumpAndSettle();
    expect(find.text('After'), findsOneWidget);
  });
}
