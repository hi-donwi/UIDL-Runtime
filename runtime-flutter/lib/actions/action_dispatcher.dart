import 'dart:async';

import '../binding/binding_resolver.dart';
import '../evaluator/expression_evaluator.dart';
import '../evaluator/json_values.dart';
import '../spec/errors.dart';
import 'action_types.dart';

export 'action_types.dart';

typedef NavigationHandler = void Function(String route, Map<String, dynamic>? params);
typedef SnackbarHandler = void Function(String message);
/// Receives a `mutate` written as `{"mutation": ..., "payload": ...}`, the shape this runtime read
/// before the spec's. A `mutate` with `operation` and `collection` goes to [MutationRequestHandler].
/// It goes with `onMutate`, in the first release that may break the API (ADR-0024).
typedef MutationHandler = Future<dynamic> Function(String mutation, Map<String, dynamic> payload);
typedef MutationRequestHandler = Future<dynamic> Function(MutationRequest request);
typedef CommandHandler = Future<dynamic> Function(String command, Map<String, dynamic> params);
typedef DownloadHandler = Future<void> Function(String url, String? filename);
typedef ApiHandler = Future<Map<String, dynamic>> Function(String url, String method, Map<String, dynamic>? body, Map<String, String>? headers);
typedef QueryHandler = Future<List<Map<String, dynamic>>> Function(String target, Map<String, dynamic> params);
typedef UploadHandler = Future<Map<String, dynamic>> Function(String url, String filePath, String fieldName, Map<String, String>? headers);
typedef DialogHandler = Future<bool> Function(String title, String message, String? confirmLabel, String? cancelLabel);
typedef ClipboardHandler = Future<void> Function(String text);
typedef SubscriptionHandler = FutureOr<Stream<dynamic>?> Function(
  String url, {
  String? protocol,
  String? topic,
  Map<String, String>? headers,
  Map<String, dynamic>? params,
});
typedef UnsubscribeHandler = FutureOr<void> Function(String subscriptionId);

/// Why `onMutate` is deprecated, wherever a host can pass it.
const String onMutateDeprecation =
    'Use onMutationRequest. onMutate receives only the mutation and payload shape that the schema '
    'does not allow, and goes in the first release that may break the API (ADR-0024).';

class ActionDispatcher {
  final Map<String, dynamic> state;
  final Map<String, dynamic> scope;
  final NavigationHandler? onNavigate;
  final SnackbarHandler? onSnackbar;
  @Deprecated(onMutateDeprecation)
  final MutationHandler? onMutate;
  final MutationRequestHandler? onMutationRequest;

  /// The document's `dataSources`, which the `query` action runs one of.
  final Map<String, dynamic>? dataSources;
  final CommandHandler? onCommand;
  final DownloadHandler? onDownload;
  final ApiHandler? onApi;
  final QueryHandler? onQuery;
  final UploadHandler? onUpload;
  final DialogHandler? onConfirm;
  final ClipboardHandler? onClipboard;
  final SubscriptionHandler? onSubscribe;
  final UnsubscribeHandler? onUnsubscribe;
  final void Function()? onStateChanged;

  Map<String, StreamSubscription<dynamic>> _activeSubscriptions = {};

  Map<String, StreamSubscription<dynamic>> get activeSubscriptions =>
      Map.unmodifiable(_activeSubscriptions);

  bool isSubscribed(String id) => _activeSubscriptions.containsKey(id);

  ActionDispatcher({
    required this.state,
    required this.scope,
    this.onNavigate,
    this.onSnackbar,
    @Deprecated(onMutateDeprecation) this.onMutate,
    this.onMutationRequest,
    this.dataSources,
    this.onCommand,
    this.onDownload,
    this.onApi,
    this.onQuery,
    this.onUpload,
    this.onConfirm,
    this.onClipboard,
    this.onSubscribe,
    this.onUnsubscribe,
    this.onStateChanged,
  });

  /// Takes the place of [before], which had other handlers for the same state: what it
  /// subscribed to goes on, and is this dispatcher's to cancel. [before] is not disposed.
  void continueFrom(ActionDispatcher before) {
    _activeSubscriptions = before._activeSubscriptions;
  }

  Future<void> cancelSubscription(String id) async {
    final sub = _activeSubscriptions.remove(id);
    if (sub != null) {
      await sub.cancel();
      await onUnsubscribe?.call(id);
    }
  }

  Future<void> cancelAllSubscriptions() async {
    final entries = _activeSubscriptions.entries.toList();
    _activeSubscriptions.clear();
    for (final entry in entries) {
      await entry.value.cancel();
      await onUnsubscribe?.call(entry.key);
    }
  }

  void dispose() {
    cancelAllSubscriptions();
  }

  static const Set<String> knownActionKinds = {
    'sequence',
    'if',
    'setState',
    'navigate',
    'api',
    'mutate',
    'command',
    'download',
    'query',
    'showSnackbar',
    'showDialog',
    'validate',
    'upload',
    'confirm',
    'copyToClipboard',
    'subscribe',
    'unsubscribe',
  };

  static bool isReservedDataEnvelopePath(String path) {
    final normalized = path.startsWith('state.') ? path.substring(6) : path;
    return normalized == r'$data' || normalized.startsWith(r'$data.');
  }

  /// The fields through which an action of the spec names a state path that it writes, and the
  /// `resultPath` and `errorPath` this runtime also reads for `api` and `query`.
  static const Map<String, List<String>> _statePathFields = {
    'mutate': ['statusPath', 'errorPath', 'fieldErrorsPath', 'resultPath'],
    'command': ['statusPath', 'errorPath', 'fieldErrorsPath', 'resultPath'],
    'download': ['statusPath', 'errorPath', 'resultPath'],
    'api': ['dataSource', 'resultPath', 'errorPath'],
    'query': ['resultPath', 'errorPath'],
  };

  static void _assertWritableStatePath(String field, Object? path) {
    String? reason;
    if (path is! String || path.isEmpty || path == 'state.') {
      reason = '$field must be a non-empty state path.';
    } else if (isReservedDataEnvelopePath(path)) {
      reason = '$field "$path" targets the reserved \$data envelope. Documents may read state.\$data.* but must not write it.';
    } else if (path.split('.').any(isReservedSegment)) {
      reason = '$field "$path" names a reserved path segment.';
    }
    if (reason != null) throw UidlException(code: UidlErrorCodes.invalidState, message: reason);
  }

  /// Refuses the action for the first path it may not write, before it writes anything or
  /// calls the host (mutations.md, rule 6). A path that is left out is not written.
  static void _assertWritableStatePaths(String kind, Map<String, dynamic> config) {
    for (final field in _statePathFields[kind]!) {
      final path = config[field];
      if (path == null || path == '') continue;
      _assertWritableStatePath('$kind.$field', path);
    }
  }

  void _write(Object? path, Object? value) {
    if (path is! String || path.isEmpty) return;
    setByPath(state, path.startsWith('state.') ? path.substring(6) : path, value);
    onStateChanged?.call();
  }

  /// The keys that make the value of a `setState` an expression. The specification has the first
  /// two; documents for earlier versions of this runtime also write one without its `$expr`.
  static const List<String> _expressionKeys = [r'$bind', r'$expr', 'op', 'literal'];

  /// What `setState` writes for `value`. Any other map or list is the document's own data.
  static dynamic _valueToWrite(dynamic value, Map<String, dynamic> scope) {
    final isExpression = value is Map && _expressionKeys.any(value.containsKey);
    return isExpression ? ExpressionEvaluator.evaluate(value, scope) : value;
  }

  /// `value` with every `{"$bind": ...}` and `{"$expr": ...}` in it resolved against `scope`.
  /// Any other map or list is the document's own data and is taken as it is. A key whose value
  /// leads to nothing is left out, so a host does not take it for a `null` to write.
  static dynamic _resolve(dynamic value, Map<String, dynamic> scope) {
    final resolved = _resolveOrMissing(value, scope);
    return resolved is Missing ? null : resolved;
  }

  static Object? _resolveOrMissing(Object? value, Map<String, dynamic> scope) {
    if (value is Map) {
      if (value.containsKey(r'$bind') || value.containsKey(r'$expr')) {
        return evaluateOrMissing(value, scope);
      }
      final resolved = <String, dynamic>{};
      value.forEach((key, item) {
        final under = _resolveOrMissing(item, scope);
        if (under is! Missing) resolved['$key'] = under;
      });
      return resolved;
    }
    if (value is List) return [for (final item in value) _resolve(item, scope)];
    return value;
  }

  static UidlException _failed(String message) =>
      UidlException(code: UidlErrorCodes.runtime, message: message);

  static String _messageOf(Object error) {
    if (error is ActionException) return error.message;
    if (error is UidlException) return error.message;
    return error.toString();
  }

  /// Runs a `mutate`, `command` or `download`: the status and error paths while it runs, the
  /// result or the failure when it ends, and then `onSuccess` or `onError`. A failure is also
  /// shown through [onSnackbar]; when nothing can show it, it is thrown, so it is never silent.
  /// What the follow-up action throws is its own failure and leaves the outcome as it was.
  Future<void> _runHostAction<R>(
    Map<String, dynamic> config, {
    required R Function() request,
    required Future<dynamic> Function(R request)? run,
    required String refusal,
    Map<String, dynamic> Function(R request)? describe,
  }) async {
    final fieldErrorsPath = config['fieldErrorsPath'];
    _write(config['statusPath'], 'loading');
    _write(config['errorPath'], null);
    _write(fieldErrorsPath, <String, dynamic>{});

    R? built;
    dynamic data;
    try {
      built = request();
      if (run == null) throw _failed(refusal);
      data = await run(built as R);
    } catch (error, stackTrace) {
      final message = _messageOf(error);
      final code = error is ActionException ? error.code : null;
      final fields = error is ActionException ? error.fields : null;
      _write(config['statusPath'], 'error');
      _write(config['errorPath'], message);
      _write(fieldErrorsPath, <String, dynamic>{...?fields});
      final response = <String, dynamic>{
        'success': false,
        if (built != null && describe != null) 'request': describe(built as R),
        'error': message,
        'code': ?code,
        'fields': ?fields,
      };
      onSnackbar?.call(message);
      if (config['onError'] != null) {
        await execute(config['onError'], response);
      } else if (onSnackbar == null && config['statusPath'] == null && config['errorPath'] == null) {
        Error.throwWithStackTrace(error, stackTrace);
      }
      return;
    }

    _write(config['resultPath'], data);
    _write(config['errorPath'], null);
    _write(fieldErrorsPath, <String, dynamic>{});
    _write(config['statusPath'], 'success');
    if (config['onSuccess'] != null) await execute(config['onSuccess'], data);
  }

  static MutationRequest _mutationRequest(Map<String, dynamic> config, Map<String, dynamic> scope) {
    const operations = {'create', 'update', 'delete', 'transition'};
    final operation = config['operation'];
    if (operation is! String || !operations.contains(operation)) {
      throw _failed('"mutate.operation" must be one of ${operations.join(', ')}');
    }
    final collection = _resolve(config['collection'], scope);
    if (collection is! String || collection.isEmpty) {
      throw _failed('"mutate.collection" must resolve to a non-empty string');
    }
    final id = _resolve(config['id'], scope);
    if (id != null && !((id is String && id.isNotEmpty) || (id is num && id.isFinite))) {
      throw _failed('"mutate.id" must resolve to a non-empty string or finite number');
    }
    final payload = _resolve(config['payload'], scope);
    if (payload != null && payload is! Map) throw _failed('"mutate.payload" must resolve to an object');
    final transition = _resolve(config['transition'], scope);
    if (transition != null && (transition is! String || transition.isEmpty)) {
      throw _failed('"mutate.transition" must resolve to a non-empty string');
    }
    final version = _resolve(config['version'], scope);
    if (version != null && !(version is num && version.isFinite)) {
      throw _failed('"mutate.version" must resolve to a finite number');
    }
    if (operation != 'create' && id == null) throw _failed('"mutate.$operation" requires an id');
    if (operation == 'transition' && transition == null) {
      throw _failed('"mutate.transition" actions require a transition name');
    }
    return MutationRequest(
      operation: operation,
      collection: collection,
      id: id as Object?,
      payload: payload == null ? null : Map<String, dynamic>.from(payload as Map),
      transition: transition as String?,
      version: version as num?,
    );
  }

  /// Runs the declared `$query` source a `query` action names, and writes its lifetime into
  /// `state.$data.<target>` and its rows into `data.<target>` (queries.md).
  Future<void> _runQuery(Map<String, dynamic> config, Map<String, dynamic> scope) async {
    final target = _resolve(config['target'], scope)?.toString() ?? '';
    final source = dataSources?[target];
    final descriptor = source is Map ? source[r'$query'] : null;
    // `params` and `resultPath` are keys this runtime read before, for a target it need not declare.
    final isOwnShape = config.containsKey('params') || config.containsKey('resultPath');

    void writeSource(String field, Object? value) {
      if (descriptor == null) return;
      setByPath(state, r'$data.' '$target.$field', value);
      onStateChanged?.call();
    }

    List<Map<String, dynamic>> rows;
    try {
      if (target.isEmpty) throw _failed('"query" action requires a non-empty target string');
      if (dataSources != null && descriptor == null && !isOwnShape) {
        throw _failed('"query" action target "$target" is not a declared \$query data source');
      }
      if (onQuery == null) throw _failed('"query" actions are refused without an onQuery handler');
      final params = _resolve(config['params'] ?? descriptor ?? const <String, dynamic>{}, scope);
      writeSource('status', 'loading');
      rows = await onQuery!(target, params is Map ? Map<String, dynamic>.from(params) : <String, dynamic>{});
    } catch (error, stackTrace) {
      final message = _messageOf(error);
      writeSource('status', 'error');
      writeSource('error', <String, dynamic>{'message': message});
      _write(config['errorPath'], <String, dynamic>{'error': error.toString()});
      onSnackbar?.call(message);
      if (config['onError'] != null) {
        await execute(config['onError'], <String, dynamic>{'target': target, 'error': message});
      } else if (onSnackbar == null && config['errorPath'] == null && descriptor == null) {
        Error.throwWithStackTrace(error, stackTrace);
      }
      return;
    }

    writeSource('rows', rows);
    writeSource('total', rows.length);
    writeSource('error', null);
    writeSource('status', 'success');
    final display = scope['data'];
    if (descriptor != null && display is Map) display[target] = rows;
    _write(config['resultPath'], rows);
    onStateChanged?.call();
    if (config['onSuccess'] != null) await execute(config['onSuccess'], rows);
  }

  Future<void> _runApi(Map<String, dynamic> config, Map<String, dynamic> scope) async {
    final url = _resolve(config['url'], scope)?.toString() ?? '';
    final method = (config['method'] as String?)?.toUpperCase() ?? 'GET';
    final body = config['body'] is Map ? Map<String, dynamic>.from(config['body'] as Map) : null;
    final headers = config['headers'] is Map
        ? Map<String, String>.from((config['headers'] as Map).map((k, v) => MapEntry(k.toString(), v.toString())))
        : null;

    Map<String, dynamic> result;
    try {
      if (url.isEmpty) throw _failed('"api.url" must resolve to a non-empty string');
      if (onApi == null) throw _failed('"api" actions are refused without an onApi handler');
      result = await onApi!(url, method, body, headers);
    } catch (error, stackTrace) {
      _write(config['errorPath'], <String, dynamic>{'error': error.toString()});
      onSnackbar?.call(_messageOf(error));
      if (onSnackbar == null && config['errorPath'] == null) Error.throwWithStackTrace(error, stackTrace);
      return;
    }

    _write(config['dataSource'], result);
    _write(config['resultPath'], result);
  }

  Future<void> execute(dynamic action, [dynamic eventPayload]) async {
    if (action == null) return;

    if (action is List) {
      for (final subAction in action) {
        await execute(subAction, eventPayload);
      }
      return;
    }

    if (action is! Map<String, dynamic> && action is! Map) {
      throw UidlException(
        code: UidlErrorCodes.unknownAction,
        message: 'Action must be an object or sequence of objects',
      );
    }

    final map = Map<String, dynamic>.from(action as Map);

    final actionKey = map.keys.firstWhere(
      (k) => knownActionKinds.contains(k),
      orElse: () => '',
    );

    if (actionKey.isEmpty) {
      throw UidlException(
        code: UidlErrorCodes.unknownAction,
        message: 'Unknown action type in $map. Known kinds: $knownActionKinds',
      );
    }

    final actionConfig = map[actionKey];
    final effectiveScope = eventPayload != null
        ? <String, dynamic>{...scope, 'event': eventPayload}
        : scope;

    switch (actionKey) {
      case 'sequence':
        if (actionConfig is List) {
          for (final step in actionConfig) {
            await execute(step, eventPayload);
          }
        }
        break;

      case 'if':
        if (actionConfig is Map) {
          final cond = actionConfig['condition'] ?? actionConfig['test'];
          final conditionResult = ExpressionEvaluator.evaluateCondition(cond, effectiveScope);
          if (conditionResult) {
            if (actionConfig.containsKey('then')) {
              await execute(actionConfig['then'], eventPayload);
            }
          } else {
            if (actionConfig.containsKey('else')) {
              await execute(actionConfig['else'], eventPayload);
            }
          }
        }
        break;

      case 'setState':
        if (actionConfig is Map) {
          final path = actionConfig['path'] ?? actionConfig['target'];
          _assertWritableStatePath('setState.path', path);
          final value = actionConfig['value'];
          // `value: null`, or no value, means what the event produced (actions.md).
          _write(path, value == null ? eventPayload : _valueToWrite(value, effectiveScope));
        }
        break;

      case 'navigate':
        if (actionConfig is Map) {
          // The route is a string or `{"name": ..., "params": ...}`, and either may be bound.
          var route = _resolve(actionConfig['route'] ?? actionConfig['url'], effectiveScope);
          var params = actionConfig['params'];
          if (route is Map) {
            params = route['params'] ?? params;
            route = route['name'] ?? route['path'];
          }
          if (route is String && route.isNotEmpty) {
            onNavigate?.call(route, params is Map ? Map<String, dynamic>.from(params) : null);
          }
        } else if (actionConfig is String) {
          onNavigate?.call(actionConfig, null);
        }
        break;

      case 'showSnackbar':
        if (actionConfig is Map) {
          final msg = actionConfig['message']?.toString() ?? '';
          onSnackbar?.call(msg);
        } else if (actionConfig is String) {
          onSnackbar?.call(actionConfig);
        }
        break;

      case 'mutate':
        if (actionConfig is Map) {
          final config = Map<String, dynamic>.from(actionConfig);
          _assertWritableStatePaths('mutate', config);
          if (config.containsKey('operation') || config.containsKey('collection')) {
            await _runHostAction<MutationRequest>(
              config,
              request: () => _mutationRequest(config, effectiveScope),
              run: onMutationRequest,
              refusal: '"mutate" with an operation and a collection is refused without an onMutationRequest handler',
              describe: (request) => request.toMap(),
            );
          } else {
            await _runHostAction<(String, Map<String, dynamic>)>(
              config,
              request: () {
                final payload = _resolve(config['payload'], effectiveScope);
                return (
                  config['mutation']?.toString() ?? '',
                  payload is Map ? Map<String, dynamic>.from(payload) : <String, dynamic>{},
                );
              },
              run: onMutate == null ? null : (request) => onMutate!(request.$1, request.$2),
              refusal: '"mutate" actions are refused without an onMutate handler',
            );
          }
        }
        break;

      case 'command':
        // The spec's shape: {"command": {"name": <resolvable>, "payload"?: <resolvable>}}.
        // `command` and `params` are the keys this runtime read before; they still work.
        if (actionConfig is Map) {
          final config = Map<String, dynamic>.from(actionConfig);
          _assertWritableStatePaths('command', config);
          await _runHostAction<(String, Map<String, dynamic>)>(
            config,
            request: () {
              final name = _resolve(config['name'] ?? config['command'], effectiveScope);
              if (name is! String || name.isEmpty) throw _failed('"command.name" must resolve to a non-empty string');
              final payload = _resolve(config['payload'] ?? config['params'], effectiveScope);
              if (payload != null && payload is! Map) throw _failed('"command.payload" must resolve to an object');
              return (name, payload == null ? <String, dynamic>{} : Map<String, dynamic>.from(payload as Map));
            },
            run: onCommand == null ? null : (request) => onCommand!(request.$1, request.$2),
            refusal: '"command" actions are refused without an onCommand handler',
            describe: (request) => <String, dynamic>{'name': request.$1, 'payload': request.$2},
          );
        }
        break;

      case 'download':
        if (actionConfig is Map) {
          final config = Map<String, dynamic>.from(actionConfig);
          _assertWritableStatePaths('download', config);
          await _runHostAction<(String, String?)>(
            config,
            request: () {
              final url = _resolve(config['url'], effectiveScope);
              if (url is! String || url.isEmpty) throw _failed('"download.url" must resolve to a non-empty string');
              return (url, _resolve(config['filename'], effectiveScope)?.toString());
            },
            run: onDownload == null
                ? null
                : (request) async {
                    await onDownload!(request.$1, request.$2);
                    return null;
                  },
            refusal: '"download" actions are refused without an onDownload handler',
            describe: (request) => <String, dynamic>{'url': request.$1, if (request.$2 != null) 'filename': request.$2},
          );
        }
        break;

      case 'api':
        if (actionConfig is Map) {
          final config = Map<String, dynamic>.from(actionConfig);
          _assertWritableStatePaths('api', config);
          await _runApi(config, effectiveScope);
        }
        break;

      case 'query':
        if (actionConfig is Map) {
          final config = Map<String, dynamic>.from(actionConfig);
          _assertWritableStatePaths('query', config);
          await _runQuery(config, effectiveScope);
        }
        break;

      case 'showDialog':
        if (actionConfig is Map) {
          final title = actionConfig['title']?.toString() ?? 'Notice';
          // The spec names it `content`; `message` is the key this runtime read before.
          final message = (actionConfig['content'] ?? actionConfig['message'])?.toString() ?? '';
          if (onConfirm != null) {
            await onConfirm!(title, message, 'OK', null);
          } else {
            onSnackbar?.call(message);
          }
        }
        break;

      case 'confirm':
        if (actionConfig is Map) {
          final title = actionConfig['title']?.toString() ?? 'Confirm';
          final message = actionConfig['message']?.toString() ?? '';
          final confirmLabel = actionConfig['confirmLabel']?.toString();
          final cancelLabel = actionConfig['cancelLabel']?.toString();

          bool confirmed = true;
          if (onConfirm != null) {
            confirmed = await onConfirm!(title, message, confirmLabel, cancelLabel);
          }

          if (confirmed) {
            if (actionConfig.containsKey('then')) {
              await execute(actionConfig['then'], eventPayload);
            }
          } else {
            if (actionConfig.containsKey('else')) {
              await execute(actionConfig['else'], eventPayload);
            }
          }
        }
        break;

      case 'upload':
        if (actionConfig is Map) {
          final url = ExpressionEvaluator.evaluate(actionConfig['url'], scope)?.toString() ?? '';
          final filePath = ExpressionEvaluator.evaluate(actionConfig['filePath'], scope)?.toString() ?? '';
          final fieldName = actionConfig['fieldName']?.toString() ?? 'file';
          final headers = actionConfig['headers'] is Map
              ? Map<String, String>.from(
                  (actionConfig['headers'] as Map).map((k, v) => MapEntry(k.toString(), v.toString())))
              : null;
          final resultPath = actionConfig['resultPath'] as String?;

          if (url.isNotEmpty && onUpload != null) {
            try {
              final result = await onUpload!(url, filePath, fieldName, headers);
              if (resultPath != null) {
                final targetPath = resultPath.startsWith('state.') ? resultPath.substring(6) : resultPath;
                setByPath(state, targetPath, result);
                onStateChanged?.call();
              }
            } catch (e) {
              final errorPath = actionConfig['errorPath'] as String?;
              if (errorPath != null) {
                final targetPath = errorPath.startsWith('state.') ? errorPath.substring(6) : errorPath;
                setByPath(state, targetPath, {'error': e.toString()});
                onStateChanged?.call();
              }
            }
          }
        }
        break;

      case 'copyToClipboard':
        final text = (actionConfig is Map
            ? ExpressionEvaluator.evaluate(actionConfig['text'], scope)?.toString()
            : actionConfig?.toString()) ?? '';
        if (text.isNotEmpty) {
          if (onClipboard != null) {
            await onClipboard!(text);
          } else {
            onSnackbar?.call('Copied to clipboard');
          }
        }
        break;

      case 'subscribe':
        if (actionConfig is Map) {
          final url = ExpressionEvaluator.evaluate(actionConfig['url'], scope)?.toString() ?? '';
          final topic = ExpressionEvaluator.evaluate(
            actionConfig['topic'] ?? actionConfig['channel'],
            scope,
          )?.toString();
          final protocol = actionConfig['protocol']?.toString() ?? 'sse';
          final subId = actionConfig['id']?.toString() ??
              (url.isNotEmpty ? url : (topic ?? 'default_stream'));

          final isCancel = actionConfig['cancel'] == true || actionConfig['unsubscribe'] == true;
          if (isCancel) {
            await cancelSubscription(subId);
            break;
          }

          final targetPathRaw = (actionConfig['targetState'] ?? actionConfig['resultPath']) as String?;
          if (targetPathRaw != null && ActionDispatcher.isReservedDataEnvelopePath(targetPathRaw)) {
            throw UidlException(
              code: UidlErrorCodes.invalidState,
              message:
                  'subscribe target "$targetPathRaw" targets the reserved \$data envelope. Documents may read state.\$data.* but must not write it.',
            );
          }

          if (onSubscribe == null) {
            final errorPath = actionConfig['errorPath'] as String?;
            if (errorPath != null) {
              final targetPath = errorPath.startsWith('state.') ? errorPath.substring(6) : errorPath;
              setByPath(state, targetPath, {'error': 'Subscription handler not configured'});
              onStateChanged?.call();
            }
            if (actionConfig.containsKey('onError')) {
              await execute(actionConfig['onError'], {'error': 'Subscription handler not configured'});
            }
            break;
          }

          // Cancel prior subscription with identical ID to prevent duplicate listeners
          if (_activeSubscriptions.containsKey(subId)) {
            await cancelSubscription(subId);
          }

          final headers = actionConfig['headers'] is Map
              ? Map<String, String>.from(
                  (actionConfig['headers'] as Map).map((k, v) => MapEntry(k.toString(), v.toString())))
              : null;
          final params = actionConfig['params'] is Map
              ? Map<String, dynamic>.from(actionConfig['params'] as Map)
              : null;

          final targetPath = targetPathRaw != null
              ? (targetPathRaw.startsWith('state.') ? targetPathRaw.substring(6) : targetPathRaw)
              : null;

          final mode = actionConfig['mode']?.toString().toLowerCase();
          final maxItems = actionConfig['maxItems'] as int?;

          try {
            final stream = await onSubscribe!(
              url,
              protocol: protocol,
              topic: topic,
              headers: headers,
              params: params,
            );

            if (stream == null) {
              break;
            }

            // ignore: cancel_subscriptions
            late final StreamSubscription<dynamic> subscription;
            subscription = stream.listen(
              (eventData) async {
                if (targetPath != null) {
                  final dynamic dataPayload = (eventData is Map && eventData.containsKey('data'))
                      ? eventData['data']
                      : eventData;

                  final currentVal = resolvePath('state.$targetPath', scope);

                  if (mode == 'append' || (mode == null && currentVal is List)) {
                    final list = currentVal is List ? List<dynamic>.from(currentVal) : <dynamic>[];
                    list.add(dataPayload);
                    if (maxItems != null && maxItems > 0 && list.length > maxItems) {
                      list.removeRange(0, list.length - maxItems);
                    }
                    setByPath(state, targetPath, list);
                  } else if (mode == 'merge' || (mode == null && currentVal is Map && dataPayload is Map)) {
                    final currentMap = currentVal is Map
                        ? Map<String, dynamic>.from(currentVal)
                        : <String, dynamic>{};
                    if (dataPayload is Map) {
                      for (final entry in dataPayload.entries) {
                        currentMap[entry.key.toString()] = entry.value;
                      }
                    }
                    setByPath(state, targetPath, currentMap);
                  } else {
                    setByPath(state, targetPath, dataPayload);
                  }

                  onStateChanged?.call();
                }

                if (actionConfig.containsKey('onData')) {
                  await execute(actionConfig['onData'], eventData);
                }
              },
              onError: (dynamic error) async {
                final errorPath = actionConfig['errorPath'] as String?;
                if (errorPath != null) {
                  final targetErrPath = errorPath.startsWith('state.') ? errorPath.substring(6) : errorPath;
                  setByPath(state, targetErrPath, {'error': error.toString()});
                  onStateChanged?.call();
                }
                if (actionConfig.containsKey('onError')) {
                  await execute(actionConfig['onError'], {'error': error.toString()});
                }
              },
              onDone: () {
                _activeSubscriptions.remove(subId);
              },
              cancelOnError: false,
            );

            _activeSubscriptions[subId] = subscription;
          } catch (e) {
            final errorPath = actionConfig['errorPath'] as String?;
            if (errorPath != null) {
              final targetPath = errorPath.startsWith('state.') ? errorPath.substring(6) : errorPath;
              setByPath(state, targetPath, {'error': e.toString()});
              onStateChanged?.call();
            }
            if (actionConfig.containsKey('onError')) {
              await execute(actionConfig['onError'], {'error': e.toString()});
            }
          }
        }
        break;

      case 'unsubscribe':
        final subId = actionConfig is Map
            ? (actionConfig['id'] ?? actionConfig['url'] ?? actionConfig['topic'] ?? actionConfig['channel'])?.toString()
            : actionConfig?.toString();
        if (subId != null && subId.isNotEmpty) {
          await cancelSubscription(subId);
        } else {
          await cancelAllSubscriptions();
        }
        break;

      case 'validate':
        break;
    }
  }
}
