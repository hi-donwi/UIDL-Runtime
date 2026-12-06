import '../actions/action_dispatcher.dart';
import '../data/data_source.dart';
import '../model/document.dart';
import '../registry/component_registry.dart';

class UidlRenderContext {
  final Map<String, dynamic> state;
  final Map<String, dynamic> data;
  final Map<String, dynamic> session;
  final Map<String, dynamic> route;
  final ComponentRegistry registry;
  late final ActionDispatcher dispatcher;

  UidlRenderContext({
    required this.state,
    required this.data,
    required this.session,
    required this.route,
    ComponentRegistry? registry,
    Map<String, dynamic>? dataSources,
    NavigationHandler? onNavigate,
    SnackbarHandler? onSnackbar,
    @Deprecated(onMutateDeprecation) MutationHandler? onMutate,
    MutationRequestHandler? onMutationRequest,
    CommandHandler? onCommand,
    DownloadHandler? onDownload,
    ApiHandler? onApi,
    QueryHandler? onQuery,
    UploadHandler? onUpload,
    DialogHandler? onConfirm,
    ClipboardHandler? onClipboard,
    SubscriptionHandler? onSubscribe,
    UnsubscribeHandler? onUnsubscribe,
    void Function()? onStateChanged,
  }) : registry = registry ?? ComponentRegistry() {
    dispatcher = ActionDispatcher(
      state: state,
      scope: scope,
      onNavigate: onNavigate,
      onSnackbar: onSnackbar,
      onMutate: onMutate,
      onMutationRequest: onMutationRequest,
      dataSources: dataSources,
      onCommand: onCommand,
      onDownload: onDownload,
      onApi: onApi,
      onQuery: onQuery,
      onUpload: onUpload,
      onConfirm: onConfirm,
      onClipboard: onClipboard,
      onSubscribe: onSubscribe,
      onUnsubscribe: onUnsubscribe,
      onStateChanged: onStateChanged,
    );
  }

  factory UidlRenderContext.fromDocument(
    UidlDocument document, {
    Map<String, dynamic>? initialData,
    Map<String, dynamic>? session,
    Map<String, dynamic>? route,
    ComponentRegistry? registry,
    NavigationHandler? onNavigate,
    SnackbarHandler? onSnackbar,
    @Deprecated(onMutateDeprecation) MutationHandler? onMutate,
    MutationRequestHandler? onMutationRequest,
    CommandHandler? onCommand,
    DownloadHandler? onDownload,
    ApiHandler? onApi,
    QueryHandler? onQuery,
    UploadHandler? onUpload,
    DialogHandler? onConfirm,
    ClipboardHandler? onClipboard,
    SubscriptionHandler? onSubscribe,
    UnsubscribeHandler? onUnsubscribe,
    void Function()? onStateChanged,
  }) {
    final state = Map<String, dynamic>.from(document.initialState);
    final data = Map<String, dynamic>.from(initialData ?? {});

    DataSourceRunner.initializeDataSources(document.dataSources, state, data);

    return UidlRenderContext(
      state: state,
      data: data,
      session: session ?? {},
      route: route ?? {},
      registry: registry,
      dataSources: document.dataSources,
      onNavigate: onNavigate,
      onSnackbar: onSnackbar,
      onMutate: onMutate,
      onMutationRequest: onMutationRequest,
      onCommand: onCommand,
      onDownload: onDownload,
      onApi: onApi,
      onQuery: onQuery,
      onUpload: onUpload,
      onConfirm: onConfirm,
      onClipboard: onClipboard,
      onSubscribe: onSubscribe,
      onUnsubscribe: onUnsubscribe,
      onStateChanged: onStateChanged,
    );
  }

  Map<String, dynamic> get scope => {
        'state': state,
        'data': data,
        'session': session,
        'route': route,
      };

  bool isSubscribed(String id) => dispatcher.isSubscribed(id);

  Future<void> cancelSubscription(String id) => dispatcher.cancelSubscription(id);

  void dispose() {
    dispatcher.dispose();
  }
}
