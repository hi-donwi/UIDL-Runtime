import 'package:flutter/material.dart';
import '../actions/action_dispatcher.dart';
import '../data/data_source.dart';
import '../model/document.dart';
import '../model/node.dart';
import '../registry/component_registry.dart';
import '../spec/constants.dart';
import '../theme/theme_resolver.dart';
import 'render_context.dart';
import 'rendered_node.dart';

class UidlRenderer extends StatefulWidget {
  final UidlDocument document;
  final UidlRenderContext? context;
  final Map<String, dynamic>? initialData;
  final Map<String, dynamic>? session;
  final Map<String, dynamic>? route;
  final ComponentRegistry? registry;
  final NavigationHandler? onNavigate;
  final SnackbarHandler? onSnackbar;
  @Deprecated(onMutateDeprecation)
  final MutationHandler? onMutate;
  final MutationRequestHandler? onMutationRequest;
  final CommandHandler? onCommand;
  final DownloadHandler? onDownload;
  final ApiHandler? onApi;
  final QueryHandler? onQuery;
  final UploadHandler? onUpload;
  final DialogHandler? onConfirm;
  final ClipboardHandler? onClipboard;
  final SubscriptionHandler? onSubscribe;
  final UnsubscribeHandler? onUnsubscribe;
  final ThemeData? theme;

  /// How many nodes the document may show. One that shows more is not built at all (ADR-0026).
  final int maxRenderedNodes;

  const UidlRenderer({
    super.key,
    required this.document,
    this.context,
    this.initialData,
    this.session,
    this.route,
    this.registry,
    this.onNavigate,
    this.onSnackbar,
    @Deprecated(onMutateDeprecation) this.onMutate,
    this.onMutationRequest,
    this.onCommand,
    this.onDownload,
    this.onApi,
    this.onQuery,
    this.onUpload,
    this.onConfirm,
    this.onClipboard,
    this.onSubscribe,
    this.onUnsubscribe,
    this.theme,
    this.maxRenderedNodes = maxRenderedNodeCount,
  });

  @override
  State<UidlRenderer> createState() => _UidlRendererState();
}

class _UidlRendererState extends State<UidlRenderer> {
  late UidlRenderContext _context;

  @override
  void initState() {
    super.initState();
    _context = widget.context ?? _ownContext();
  }

  /// A host that passes something new is obeyed. The document keeps its state while its `id` and
  /// the state it starts with are the same, also in an equal copy (ADR-0015).
  @override
  void didUpdateWidget(UidlRenderer before) {
    super.didUpdateWidget(before);
    final current = _context;
    final hadOwn = before.context == null;
    if (widget.context == null && hadOwn && _hasStateOf(before.document)) {
      _context = _ownContext(continued: current, before: before);
      return;
    }
    _context = widget.context ?? _ownContext();
    if (hadOwn) current.dispose();
  }

  bool _hasStateOf(UidlDocument document) {
    return document.id == widget.document.id &&
        _isSame(document.initialState, widget.document.initialState);
  }

  @override
  void dispose() {
    if (widget.context == null) {
      _context.dispose();
    }
    super.dispose();
  }

  /// The context of a document whose host passes none: a new one, or the [continued] one with
  /// what the host passes now in place of what it passed [before].
  UidlRenderContext _ownContext({UidlRenderContext? continued, UidlRenderer? before}) {
    final document = widget.document;
    final state = continued?.state ?? Map<String, dynamic>.from(document.initialState);
    final data = continued?.data ?? <String, dynamic>{};
    final given = widget.initialData ?? const <String, dynamic>{};
    data.addAll({
      for (final MapEntry(:key, :value) in given.entries)
        if (before == null || !identical(value, before.initialData?[key])) key: value,
    });
    DataSourceRunner.initializeDataSources(
      {
        for (final MapEntry(:key, :value) in document.dataSources.entries)
          if (before == null || !_isSame(value, before.document.dataSources[key])) key: value,
      },
      state,
      data,
    );

    final context = UidlRenderContext(
      state: state,
      data: data,
      session: widget.session ?? continued?.session ?? {},
      route: widget.route ?? continued?.route ?? {},
      registry: widget.registry ?? continued?.registry,
      dataSources: document.dataSources,
      onNavigate: widget.onNavigate,
      onSnackbar: widget.onSnackbar,
      onMutate: widget.onMutate,
      onMutationRequest: widget.onMutationRequest,
      onCommand: widget.onCommand,
      onDownload: widget.onDownload,
      onApi: widget.onApi,
      onQuery: widget.onQuery,
      onUpload: widget.onUpload,
      onConfirm: widget.onConfirm,
      onClipboard: widget.onClipboard,
      onSubscribe: widget.onSubscribe,
      onUnsubscribe: widget.onUnsubscribe,
      onStateChanged: () {
        if (mounted) setState(() {});
      },
    );
    if (continued != null) context.dispatcher.continueFrom(continued.dispatcher);
    return context;
  }

  @override
  Widget build(BuildContext context) {
    final nodes = renderNodes(
      widget.document,
      _context.scope,
      maxNodes: widget.maxRenderedNodes,
    );
    final shown = _widgetsOf(nodes, null);
    Widget child = shown.isEmpty ? const SizedBox.shrink() : shown.single;

    if (widget.theme != null) {
      child = Theme(data: widget.theme!, child: child);
    }

    return child;
  }

  /// The widgets that lay out what is inside them one by one.
  static const _layouts = {'Row', 'Column', 'Wrap', 'Stack', 'ListView', 'GridView'};

  /// The widgets of [nodes], which are inside [parent]. A parent that is no layout takes the items
  /// of a repeat as one column, with its own gap between them.
  List<Widget> _widgetsOf(List<RenderedNode> nodes, UidlNode? parent) {
    if (_layouts.contains(parent?.type)) return _keyed(nodes);

    final widgets = <Widget>[];
    for (var start = 0, end = 0; start < nodes.length; start = end) {
      final repeatId = nodes[start].repeatId;
      end = start + 1;
      while (end < nodes.length && nodes[end].repeatId == repeatId) {
        end += 1;
      }
      final run = _keyed(nodes.sublist(start, end));
      if (repeatId == null) {
        widgets.addAll(run);
        continue;
      }
      widgets.add(Column(
        key: _NodeKey(repeatId),
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        spacing: ThemeResolver.parseGap(parent?.style?['gap']),
        children: run,
      ));
    }
    return widgets;
  }

  /// Gives each widget a key, so it keeps its state when the nodes before it come and go.
  List<Widget> _keyed(List<RenderedNode> nodes) {
    final ids = <String>{};
    return [
      for (final rendered in nodes)
        switch (_widgetOf(rendered)) {
          final shown when shown.key == null && ids.add(rendered.node.id) =>
            KeyedSubtree(key: _NodeKey(rendered.node.id), child: shown),
          final shown => shown,
        },
    ];
  }

  Widget _widgetOf(RenderedNode rendered) {
    final node = rendered.node;
    final resolvedProps = rendered.props;
    if (rendered.problem != null) return _placeholder(node, rendered.problem!);

    final builder = _context.registry.get(node.type);
    if (builder == null) {
      return _placeholder(node, 'Unknown widget: ${node.type}');
    }

    Widget shown = builder(
      context,
      node,
      resolvedProps,
      _widgetsOf(rendered.children, node),
      (event, [payload]) {
        if (node.events != null && node.events!.containsKey(event)) {
          final action = node.events![event];
          _context.dispatcher.execute(action, payload);
        }
      },
    );

    final semanticLabel = resolvedProps['semanticLabel']?.toString() ??
        resolvedProps['ariaLabel']?.toString();
    if (semanticLabel != null) {
      shown = Semantics(
        label: semanticLabel,
        child: shown,
      );
    }

    final tooltip = resolvedProps['tooltip']?.toString();
    if (tooltip != null) {
      shown = Tooltip(
        message: tooltip,
        child: shown,
      );
    }

    final animationType = resolvedProps['animation']?.toString();
    if (animationType != null) {
      shown = AnimatedSwitcher(
        duration: const Duration(milliseconds: 300),
        child: shown,
      );
    }

    return shown;
  }

  Widget _placeholder(UidlNode node, String message) {
    return Container(
      key: ValueKey(node.id),
      padding: const EdgeInsets.all(8),
      color: Colors.red.withAlpha(50),
      child: Text('[$message]'),
    );
  }
}

bool _isSame(dynamic one, dynamic other) {
  if (identical(one, other)) return true;
  if (one is Map && other is Map) {
    return one.length == other.length &&
        one.keys.every((key) => other.containsKey(key) && _isSame(one[key], other[key]));
  }
  if (one is List && other is List) {
    if (one.length != other.length) return false;
    for (var i = 0; i < one.length; i++) {
      if (!_isSame(one[i], other[i])) return false;
    }
    return true;
  }
  return one == other;
}

/// The key of a node whose widget has none. A test that looks for `ValueKey(id)` does not find it.
class _NodeKey extends ValueKey<String> {
  const _NodeKey(super.value);
}
