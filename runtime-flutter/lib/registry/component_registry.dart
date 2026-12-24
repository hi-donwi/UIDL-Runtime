import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import '../model/node.dart';
import '../theme/grid_columns.dart';
import '../theme/theme_resolver.dart';
import '../widgets/data_widgets.dart';
import '../widgets/form_scope.dart';
import '../widgets/flex.dart';
import '../widgets/grid.dart';
import '../widgets/interactive_widgets.dart';
import '../widgets/primitive_widgets.dart';

typedef WidgetBuilderFn = Widget Function(
  BuildContext context,
  UidlNode node,
  Map<String, dynamic> props,
  List<Widget> children,
  void Function(String event, [dynamic payload]) onEvent,
);

class ComponentRegistry {
  /// React `defaultWidgets` types. Native registries must cover every name.
  static const List<String> catalogWidgetTypes = [
    'Container', 'Row', 'Column', 'Stack', 'Spacer', 'Divider',
    'Wrap', 'Positioned', 'Expanded', 'Flexible', 'AspectRatio', 'SafeArea', 'RefreshIndicator',
    'Transform', 'DraggableLayer', 'InteractiveCanvas', 'VideoPlayer', 'ImagePicker',
    'Text', 'Icon', 'Image', 'Button', 'Badge',
    'TextField', 'Checkbox', 'Switch', 'Slider', 'Select', 'Textarea', 'RadioGroup', 'Form',
    'ListView', 'GridView', 'DataTable', 'PageBar', 'Chart', 'KanbanBoard', 'TreeView',
    'Sidebar', 'Navbar', 'Toolbar',
    'Drawer', 'Panel', 'Popover', 'Dialog', 'Snackbar',
    'QRCode', 'Barcode', 'DataMatrix',
  ];

  final Map<String, WidgetBuilderFn> _builders = {};

  ComponentRegistry() {
    _registerDefaults();
  }

  void register(String type, WidgetBuilderFn builder) {
    _builders[type] = builder;
  }

  WidgetBuilderFn? get(String type) {
    return _builders[type];
  }

  Set<String> get registeredTypes => _builders.keys.toSet();

  /// `checked` is the name in the recipes and in the React runtime. Earlier versions read only `value`.
  bool _isChecked(Map<String, dynamic> props) => (props['checked'] ?? props['value']) == true;

  /// The text above or beside a field, or `null` for none.
  String? _labelOf(Map<String, dynamic> props) {
    final label = props['label']?.toString();
    return label == null || label.isEmpty ? null : label;
  }

  Widget _childColumn(List<Widget> children, {Key? key, double spacing = 0}) {
    if (children.isEmpty) return const SizedBox.shrink();
    if (children.length == 1) return children.first;
    return UidlColumn(key: key, crossAxisAlignment: CrossAxisAlignment.start, spacing: spacing, children: children);
  }

  /// The width of a field, and of a list, a chart or a video, in a row that leaves it open.
  static const _fieldWidth = 240.0;
  static const _contentWidth = 320.0;

  /// The space the style of [node] asks for between its children.
  double _gapOf(UidlNode node) => ThemeResolver.parseGap(node.style?['gap']);

  /// What the style of [node] says of [name]. A responsive value is read at its `base`.
  String? _styleOf(UidlNode node, String name) {
    final value = node.style?[name];
    return (value is Map ? value['base'] : value)?.toString();
  }

  /// How the children of [node] share the free space of its row or column: as its props say, or else
  /// the `justifyContent` of its style.
  MainAxisAlignment _mainAxisOf(UidlNode node, Map<String, dynamic> props) =>
      _parseMainAxisAlignment(props['mainAxisAlignment'] ?? _styleOf(node, 'justifyContent'));

  /// A row of [children] as [node] aligns them: in the middle of its height, unless its props or the
  /// `alignItems` of its style say otherwise.
  Widget _row(UidlNode node, Map<String, dynamic> props, List<Widget> children) => _padded(
        node,
        props,
        UidlRow(
          key: ValueKey(node.id),
          crossAxisAlignment: props['crossAxisAlignment'] == null
              ? _alignItems(node, orElse: CrossAxisAlignment.center)
              : _parseCrossAxisAlignment(props['crossAxisAlignment']),
          mainAxisAlignment: _mainAxisOf(node, props),
          spacing: _gapOf(node),
          children: children,
        ),
      );

  /// The `alignItems` of the style of [node]. A `stretch` starts where the children of the React
  /// runtime do, and leaves each its own size: a parent without an end cannot be filled.
  CrossAxisAlignment _alignItems(UidlNode node, {required CrossAxisAlignment orElse}) =>
      switch (_styleOf(node, 'alignItems')) {
        'start' || 'stretch' => CrossAxisAlignment.start,
        'center' => CrossAxisAlignment.center,
        'end' => CrossAxisAlignment.end,
        'baseline' => CrossAxisAlignment.baseline,
        _ => orElse,
      };

  /// The space [node] asks for around what is in it, in its props or its style. One below zero is
  /// none.
  EdgeInsets? _paddingOf(UidlNode node, Map<String, dynamic> props) {
    final padding = ThemeResolver.parsePadding(props['padding'] ?? node.style?['padding']);
    return padding == null || padding.isNonNegative ? padding : null;
  }

  /// The columns [node] asks for: in the CSS of its props, or else in the classes of its style, where
  /// the React runtime reads them too.
  UidlGridColumns? _columnsOf(BuildContext context, UidlNode node, Map<String, dynamic> props) {
    final css = props['style'];
    return UidlGridColumns.parse(css is Map ? css['gridTemplateColumns'] : null) ??
        UidlGridColumns.ofClasses(node.style?['display'], () => MediaQuery.sizeOf(context).width);
  }

  /// [child] with the space around it that [node] asks for.
  Widget _padded(UidlNode node, Map<String, dynamic> props, Widget child) {
    final padding = _paddingOf(node, props);
    return padding == null ? child : Padding(padding: padding, child: child);
  }

  void _registerDefaults() {
    register('Column', (context, node, props, children, onEvent) {
      // From the left edge, as in the React runtime. That one stretches the children too, which in
      // Flutter would ignore the width a child gives itself, and fails where the width has no limit.
      final own = props['crossAxisAlignment'];
      final styled = switch (_alignItems(node, orElse: CrossAxisAlignment.start)) {
        // Children above each other have no line in common.
        CrossAxisAlignment.baseline => CrossAxisAlignment.start,
        final alignment => alignment,
      };
      final column = _padded(
        node,
        props,
        UidlColumn(
          key: ValueKey(node.id),
          crossAxisAlignment: own == null ? styled : _parseCrossAxisAlignment(own, orElse: CrossAxisAlignment.start),
          mainAxisAlignment: _mainAxisOf(node, props),
          spacing: _gapOf(node),
          children: children,
        ),
      );
      // The middle or the end is that of the page, and not of the widest child.
      return own == null && styled != CrossAxisAlignment.start ? UidlFullWidth(child: column) : column;
    });

    register('Row', (context, node, props, children, onEvent) => _row(node, props, children));

    register('Container', (context, node, props, children, onEvent) {
      final color = ThemeResolver.parseColor(props['backgroundColor'] ?? node.style?['backgroundColor']);
      final padding = _paddingOf(node, props);
      final margin = ThemeResolver.parsePadding(props['margin'] ?? node.style?['margin'], prefix: 'm');
      final width = (props['width'] is num) ? (props['width'] as num).toDouble() : null;
      final height = (props['height'] is num) ? (props['height'] as num).toDouble() : null;
      final borderRadiusVal = (props['borderRadius'] is num)
          ? (props['borderRadius'] as num).toDouble()
          : (node.style?['borderRadius'] is num ? (node.style!['borderRadius'] as num).toDouble() : null);
      final borderColor = ThemeResolver.parseColor(props['borderColor'] ?? node.style?['borderColor']);
      final borderWidth = (props['borderWidth'] is num)
          ? (props['borderWidth'] as num).toDouble()
          : (node.style?['borderWidth'] is num ? (node.style!['borderWidth'] as num).toDouble() : 1.0);

      BoxDecoration? decoration;
      if (borderRadiusVal != null || borderColor != null) {
        decoration = BoxDecoration(
          color: color,
          borderRadius: borderRadiusVal != null ? BorderRadius.circular(borderRadiusVal) : null,
          border: borderColor != null ? Border.all(color: borderColor, width: borderWidth) : null,
        );
      }

      Widget content = Container(
        key: ValueKey(node.id),
        width: width,
        height: height,
        color: decoration == null ? color : null,
        decoration: decoration,
        padding: padding,
        margin: margin,
        child: children.isEmpty ? null : _childColumn(children, spacing: _gapOf(node)),
      );

      if (props.containsKey('onClick') || (node.events?.containsKey('onClick') ?? false)) {
        content = InkWell(
          key: ValueKey('${node.id}_inkwell'),
          borderRadius: borderRadiusVal != null ? BorderRadius.circular(borderRadiusVal) : null,
          onTap: () => onEvent('onClick', props['payload'] ?? props['value']),
          child: content,
        );
      }

      return content;
    });

    register('Text', (context, node, props, children, onEvent) {
      final value = props['value']?.toString() ?? props['text']?.toString() ?? '';
      final style = ThemeResolver.resolveTextStyle(node.style, context, heading: props['heading']);
      return _padded(node, props, Text(value, key: ValueKey(node.id), style: style));
    });

    register('Button', (context, node, props, children, onEvent) {
      final label = props['label']?.toString() ?? props['text']?.toString() ?? (children.isEmpty ? 'Button' : null);
      final variant = props['variant']?.toString().toLowerCase();
      final childWidget = children.isNotEmpty
          ? (children.length == 1 ? children.first : UidlRow(mainAxisSize: MainAxisSize.min, children: children))
          : (label != null ? UidlOneLine(child: Text(label)) : const SizedBox.shrink());

      void click() => onEvent('onClick', props['payload'] ?? props['value']);

      Widget button(VoidCallback? onPressed) {
        final key = ValueKey(node.id);
        return switch (variant) {
          'outline' || 'outlined' => OutlinedButton(key: key, onPressed: onPressed, child: childWidget),
          'text' => TextButton(key: key, onPressed: onPressed, child: childWidget),
          'tonal' => FilledButton.tonal(key: key, onPressed: onPressed, child: childWidget),
          _ => FilledButton(key: key, onPressed: onPressed, child: childWidget),
        };
      }

      final disabled = props['disabled'] == true || props['enabled'] == false;
      if (props['type'] != 'submit') return button(disabled ? null : click);
      return UidlSubmitButton(onClick: disabled ? null : click, builder: button);
    });

    register('TextField', (context, node, props, children, onEvent) {
      final value = props['value']?.toString() ?? '';
      final obscureText = props['obscureText'] == true;
      final readOnly = props['readOnly'] == true;
      final enabled = props['enabled'] != false;
      return UidlOwnWidth(
        maxWidth: _fieldWidth,
        child: UidlTextField(
          key: ValueKey(node.id),
          nodeId: node.id,
          value: value,
          label: _labelOf(props),
          placeholder: props['placeholder']?.toString(),
          obscureText: obscureText,
          readOnly: readOnly,
          enabled: enabled,
          onChanged: (val) => onEvent('onChange', val),
        ),
      );
    });

    register('Image', (context, node, props, children, onEvent) {
      final src = props['src']?.toString() ?? '';
      final width = props['width'] is num ? props['width'].toDouble() : null;
      final height = props['height'] is num ? props['height'].toDouble() : null;
      final fit = _parseBoxFit(props['fit']);

      if (src.startsWith('http://') || src.startsWith('https://')) {
        return Image.network(
          src,
          key: ValueKey(node.id),
          width: width,
          height: height,
          fit: fit,
          errorBuilder: (context, error, stackTrace) => _buildImagePlaceholder(node.id),
        );
      } else if (src.startsWith('asset://') || src.startsWith('assets/')) {
        final assetPath = src.startsWith('asset://') ? src.substring(8) : src;
        return Image.asset(
          assetPath,
          key: ValueKey(node.id),
          width: width,
          height: height,
          fit: fit,
          errorBuilder: (context, error, stackTrace) => _buildImagePlaceholder(node.id),
        );
      } else if (src.startsWith('file://') || src.startsWith('/')) {
        final filePath = src.startsWith('file://') ? src.substring(7) : src;
        return Image.file(
          File(filePath),
          key: ValueKey(node.id),
          width: width,
          height: height,
          fit: fit,
          errorBuilder: (context, error, stackTrace) => _buildImagePlaceholder(node.id),
        );
      } else if (src.startsWith('data:image/')) {
        try {
          final base64Data = src.split(',').last;
          final bytes = base64Decode(base64Data);
          return Image.memory(
            bytes,
            key: ValueKey(node.id),
            width: width,
            height: height,
            fit: fit,
          );
        } catch (e) {
          return _buildImagePlaceholder(node.id);
        }
      }
      return _buildImagePlaceholder(node.id);
    });

    register('ListView', (context, node, props, children, onEvent) {
      final shrinkWrap = props['shrinkWrap'] != false;
      final scrollable = props['scrollable'] != false;
      return UidlOwnWidth(
        maxWidth: _contentWidth,
        child: ListView(
          key: ValueKey(node.id),
          shrinkWrap: shrinkWrap,
          physics: scrollable ? null : const NeverScrollableScrollPhysics(),
          padding: _paddingOf(node, props),
          children: children,
        ),
      );
    });

    register('Spacer', (context, node, props, children, onEvent) {
      // The spec's documents size it in `style` (`h-14`), the documents of this runtime in `props`.
      final height = ThemeResolver.parseDimension(node.style?['height'] ?? props['height'], 'h');
      final width = ThemeResolver.parseDimension(node.style?['width'] ?? props['width'], 'w');
      if (height == null && width == null) return const Spacer();
      // A size the document gives is reserved as it is. A flexible space cannot hold one, and
      // cannot lay out at all where the room along its axis is unbounded.
      return SizedBox(key: ValueKey(node.id), width: width, height: height);
    });

    register('Divider', (context, node, props, children, onEvent) {
      return const Divider();
    });

    register('Stack', (context, node, props, children, onEvent) {
      final stack = Stack(key: ValueKey(node.id), children: children);
      // With nothing in it but children at a place, a stack is as large as it may be. A column sets no
      // end to that.
      if (children.isEmpty || children.any((child) => child is! UidlPositioned)) return stack;
      return LimitedBox(maxWidth: _contentWidth, maxHeight: _contentWidth, child: stack);
    });

    register('Icon', (context, node, props, children, onEvent) {
      final iconName = props['name']?.toString() ?? props['icon']?.toString();
      final size = props['size'] is num ? props['size'].toDouble() : null;
      final color = ThemeResolver.parseColor(props['color']);
      final iconData = _iconNamed(iconName) ?? Icons.help_outline;
      return Icon(
        iconData,
        key: ValueKey(node.id),
        size: size,
        color: color,
      );
    });

    register('Badge', (context, node, props, children, onEvent) {
      final label = props['value']?.toString() ?? props['label']?.toString() ?? '';
      // A label with a child is a mark on that child, such as a count on an icon.
      if (label.isNotEmpty && children.isNotEmpty) {
        return Badge(key: ValueKey(node.id), label: Text(label), child: children.first);
      }
      return UidlBadge(
        key: ValueKey(node.id),
        color: props['color']?.toString(),
        isPill: props['variant'] == 'pill',
        background: ThemeResolver.parseColor(props['backgroundColor'] ?? node.style?['backgroundColor']),
        padding: _paddingOf(node, props),
        style: node.style == null ? null : ThemeResolver.resolveTextStyle(node.style, context),
        icon: _iconNamed(props['iconName']?.toString()),
        child: switch (children) {
          [] => UidlOneLine(child: Text(label)),
          [final child] => child,
          _ => UidlRow(mainAxisSize: MainAxisSize.min, children: children),
        },
      );
    });

    register('Checkbox', (context, node, props, children, onEvent) {
      return UidlCheckbox(
        label: _labelOf(props),
        checkbox: Checkbox(
          key: ValueKey(node.id),
          value: _isChecked(props),
          onChanged: (value) => onEvent('onChange', value),
        ),
      );
    });

    register('Switch', (context, node, props, children, onEvent) {
      return Switch(
        key: ValueKey(node.id),
        value: _isChecked(props),
        onChanged: (value) => onEvent('onChange', value),
      );
    });

    register('Slider', (context, node, props, children, onEvent) {
      final raw = props['value'];
      final min = props['min'] is num ? props['min'].toDouble() : 0.0;
      final max = props['max'] is num ? props['max'].toDouble() : 1.0;
      final value = raw is num ? raw.toDouble().clamp(min, max).toDouble() : min;
      return Slider(
        key: ValueKey(node.id),
        value: value,
        min: min,
        max: max,
        onChanged: (v) => onEvent('onChange', v),
      );
    });

    register('Select', (context, node, props, children, onEvent) {
      final options = (props['options'] as List?) ?? const [];
      // A lookup lists the rows of a query, which have the keys of their collection.
      final valueKey = props['optionValueKey']?.toString() ?? 'value';
      final labelKey = props['optionLabelKey']?.toString() ?? 'label';
      final placeholder = props['placeholder']?.toString();
      final items = options.whereType<Map>().map((option) {
        final value = (option[valueKey] ?? option['value'])?.toString() ?? '';
        final label = (option[labelKey] ?? option['label'])?.toString() ?? value;
        return DropdownMenuItem<String>(value: value, child: Text(label));
      }).toList();
      final selected = props['value']?.toString();
      final hasSelected = items.any((item) => item.value == selected);
      return MergeSemantics(
        child: UidlLabelled(
          label: _labelOf(props),
          child: DropdownButton<String>(
            key: ValueKey(node.id),
            value: hasSelected ? selected : null,
            hint: placeholder == null ? null : Text(placeholder),
            items: items.isEmpty ? null : items,
            onChanged: (value) => onEvent('onChange', value),
          ),
        ),
      );
    });

    register('Textarea', (context, node, props, children, onEvent) {
      final value = props['value']?.toString() ?? '';
      final readOnly = props['readOnly'] == true;
      final enabled = props['enabled'] != false;
      return UidlOwnWidth(
        maxWidth: _fieldWidth,
        child: UidlTextField(
          key: ValueKey(node.id),
          nodeId: node.id,
          value: value,
          label: _labelOf(props),
          placeholder: props['placeholder']?.toString(),
          readOnly: readOnly,
          enabled: enabled,
          maxLines: 4,
          onChanged: (val) => onEvent('onChange', val),
        ),
      );
    });

    register('RadioGroup', (context, node, props, children, onEvent) {
      final groupValue = props['value']?.toString();
      final options = (props['options'] as List?) ?? const [];
      return UidlLabelled(
        label: _labelOf(props),
        child: Column(
          key: ValueKey(node.id),
          children: options.whereType<Map>().map((option) {
            final value = option['value']?.toString() ?? '';
            return RadioListTile<String>(
              title: Text(option['label']?.toString() ?? value),
              value: value,
              // ignore: deprecated_member_use
              groupValue: groupValue,
              // ignore: deprecated_member_use
              onChanged: (v) => onEvent('onChange', v),
            );
          }).toList(),
        ),
      );
    });

    register('Form', (context, node, props, children, onEvent) {
      return Form(
        key: ValueKey(node.id),
        child: UidlFormScope(
          submit: () => onEvent('onSubmit'),
          child: _padded(node, props, _childColumn(children, spacing: _gapOf(node))),
        ),
      );
    });

    register('GridView', (context, node, props, children, onEvent) {
      return UidlOwnWidth(
        maxWidth: _contentWidth,
        child: UidlGrid(
          key: ValueKey(node.id),
          columns: _columnsOf(context, node, props) ?? UidlGridColumns.two,
          spacing: _gapOf(node),
          padding: _paddingOf(node, props),
          children: children,
        ),
      );
    });

    register('DataTable', (context, node, props, children, onEvent) {
      return buildDataTable(id: node.id, props: props);
    });

    register('PageBar', (context, node, props, children, onEvent) {
      return UidlRow(key: ValueKey(node.id), children: children);
    });

    register('Chart', (context, node, props, children, onEvent) {
      return UidlOwnWidth(maxWidth: _contentWidth, child: buildChart(id: node.id, props: props));
    });

    register('KanbanBoard', (context, node, props, children, onEvent) {
      return UidlOwnWidth(maxWidth: _contentWidth, child: buildKanban(id: node.id, props: props));
    });

    register('TreeView', (context, node, props, children, onEvent) {
      return buildTreeView(id: node.id, props: props);
    });

    register('Sidebar', (context, node, props, children, onEvent) {
      return _padded(node, props, _childColumn(children, key: ValueKey(node.id), spacing: _gapOf(node)));
    });

    register('Navbar', (context, node, props, children, onEvent) {
      return _row(node, props, children);
    });

    register('Toolbar', (context, node, props, children, onEvent) {
      return _row(node, props, children);
    });

    register('Drawer', (context, node, props, children, onEvent) {
      return buildDrawer(id: node.id, props: props, children: children);
    });

    register('Panel', (context, node, props, children, onEvent) {
      final elevation = (props['elevation'] is num) ? (props['elevation'] as num).toDouble() : null;
      final color = ThemeResolver.parseColor(props['backgroundColor'] ?? props['color'] ?? node.style?['backgroundColor']);
      final margin = ThemeResolver.parsePadding(props['margin'] ?? node.style?['margin'], prefix: 'm');
      final padding = _paddingOf(node, props);

      Widget content = _childColumn(children, spacing: _gapOf(node));
      if (padding != null) {
        content = Padding(padding: padding, child: content);
      }

      return Card(
        key: ValueKey(node.id),
        elevation: elevation,
        color: color,
        margin: margin,
        child: content,
      );
    });

    register('Card', (context, node, props, children, onEvent) {
      final elevation = (props['elevation'] is num) ? (props['elevation'] as num).toDouble() : null;
      final color = ThemeResolver.parseColor(props['backgroundColor'] ?? props['color'] ?? node.style?['backgroundColor']);
      final margin = ThemeResolver.parsePadding(props['margin'] ?? node.style?['margin'], prefix: 'm');
      final padding = _paddingOf(node, props) ?? const EdgeInsets.all(12);
      final borderRadiusVal = (props['borderRadius'] is num)
          ? (props['borderRadius'] as num).toDouble()
          : (node.style?['borderRadius'] is num ? (node.style!['borderRadius'] as num).toDouble() : 12.0);

      Widget content = Padding(
        padding: padding,
        child: _childColumn(children, spacing: _gapOf(node)),
      );

      if (props.containsKey('onClick') || (node.events?.containsKey('onClick') ?? false)) {
        content = InkWell(
          key: ValueKey('${node.id}_inkwell'),
          borderRadius: BorderRadius.circular(borderRadiusVal),
          onTap: () => onEvent('onClick', props['payload'] ?? props['value']),
          child: content,
        );
      }

      return Card(
        key: ValueKey(node.id),
        elevation: elevation,
        color: color,
        margin: margin,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(borderRadiusVal),
        ),
        child: content,
      );
    });

    register('Chip', (context, node, props, children, onEvent) {
      final label = props['label']?.toString() ?? props['value']?.toString() ?? props['text']?.toString() ?? '';
      final color = ThemeResolver.parseColor(props['backgroundColor'] ?? props['color'] ?? node.style?['backgroundColor']);
      return ActionChip(
        key: ValueKey(node.id),
        label: Text(label),
        backgroundColor: color,
        onPressed: () => onEvent('onClick', props['value'] ?? label),
      );
    });

    register('Popover', (context, node, props, children, onEvent) {
      return Material(key: ValueKey(node.id), child: _childColumn(children));
    });

    register('Dialog', (context, node, props, children, onEvent) {
      return buildDialog(id: node.id, props: props, children: children);
    });

    register('Snackbar', (context, node, props, children, onEvent) {
      final message = props['message']?.toString() ?? props['value']?.toString() ?? '';
      return Text(message, key: ValueKey(node.id));
    });

    register('QRCode', (context, node, props, children, onEvent) {
      return buildCodeMark(id: node.id, kind: 'QRCode', props: props);
    });
    register('Barcode', (context, node, props, children, onEvent) {
      return buildCodeMark(id: node.id, kind: 'Barcode', props: props);
    });
    register('DataMatrix', (context, node, props, children, onEvent) {
      return buildCodeMark(id: node.id, kind: 'DataMatrix', props: props);
    });

    register('Wrap', (context, node, props, children, onEvent) {
      final direction = _parseAxis(props['direction']);
      final alignment = _parseWrapAlignment(props['alignment']);
      final spacing = props['spacing'] is num ? (props['spacing'] as num).toDouble() : 0.0;
      final runAlignment = _parseWrapAlignment(props['runAlignment']);
      final runSpacing = props['runSpacing'] is num ? (props['runSpacing'] as num).toDouble() : 0.0;
      final crossAxisAlignment = _parseWrapCrossAlignment(props['crossAxisAlignment']);
      return Wrap(
        key: ValueKey(node.id),
        direction: direction,
        alignment: alignment,
        spacing: spacing,
        runAlignment: runAlignment,
        runSpacing: runSpacing,
        crossAxisAlignment: crossAxisAlignment,
        children: children,
      );
    });

    register('Positioned', (context, node, props, children, onEvent) {
      final left = props['left'] is num ? (props['left'] as num).toDouble() : null;
      final top = props['top'] is num ? (props['top'] as num).toDouble() : null;
      final right = props['right'] is num ? (props['right'] as num).toDouble() : null;
      final bottom = props['bottom'] is num ? (props['bottom'] as num).toDouble() : null;
      final width = props['width'] is num ? (props['width'] as num).toDouble() : null;
      final height = props['height'] is num ? (props['height'] as num).toDouble() : null;
      final child = children.isNotEmpty ? children.first : const SizedBox.shrink();
      return UidlPositioned(
        key: ValueKey(node.id),
        left: left,
        top: top,
        right: right,
        bottom: bottom,
        width: width,
        height: height,
        child: child,
      );
    });

    register('Expanded', (context, node, props, children, onEvent) {
      final flex = props['flex'] is int ? props['flex'] as int : (props['flex'] is num ? (props['flex'] as num).toInt() : 1);
      final child = children.isNotEmpty ? children.first : const SizedBox.shrink();
      return UidlExpanded(
        key: ValueKey(node.id),
        flex: flex > 0 ? flex : 1,
        child: child,
      );
    });

    register('Flexible', (context, node, props, children, onEvent) {
      final flex = props['flex'] is int ? props['flex'] as int : (props['flex'] is num ? (props['flex'] as num).toInt() : 1);
      final fit = props['fit']?.toString().toLowerCase() == 'tight' ? FlexFit.tight : FlexFit.loose;
      final child = children.isNotEmpty ? children.first : const SizedBox.shrink();
      return UidlFlexible(
        key: ValueKey(node.id),
        flex: flex > 0 ? flex : 1,
        fit: fit,
        child: child,
      );
    });

    register('AspectRatio', (context, node, props, children, onEvent) {
      final ratio = props['aspectRatio'] is num
          ? (props['aspectRatio'] as num).toDouble()
          : (props['ratio'] is num ? (props['ratio'] as num).toDouble() : (16 / 9));
      final width = props['width'] is num ? (props['width'] as num).toDouble() : null;
      final height = props['height'] is num ? (props['height'] as num).toDouble() : null;
      final child = children.isNotEmpty ? children.first : const SizedBox.shrink();

      Widget widget = AspectRatio(
        key: ValueKey(node.id),
        aspectRatio: ratio > 0 ? ratio : (16 / 9),
        child: child,
      );

      if (width != null || height != null) {
        widget = SizedBox(width: width, height: height, child: widget);
      }
      return width == null && height == null ? UidlOwnWidth(maxWidth: _contentWidth, child: widget) : widget;
    });

    register('SafeArea', (context, node, props, children, onEvent) {
      final left = props['left'] != false;
      final top = props['top'] != false;
      final right = props['right'] != false;
      final bottom = props['bottom'] != false;
      return SafeArea(
        key: ValueKey(node.id),
        left: left,
        top: top,
        right: right,
        bottom: bottom,
        child: _childColumn(children),
      );
    });

    register('RefreshIndicator', (context, node, props, children, onEvent) {
      Widget childWidget;
      if (children.isEmpty) {
        childWidget = const SingleChildScrollView(
          physics: AlwaysScrollableScrollPhysics(),
          child: SizedBox.shrink(),
        );
      } else if (children.length == 1) {
        childWidget = children.first;
      } else {
        childWidget = SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          child: UidlColumn(children: children),
        );
      }
      return RefreshIndicator(
        key: ValueKey(node.id),
        onRefresh: () async {
          onEvent('onRefresh');
        },
        child: childWidget,
      );
    });

    register('Transform', (context, node, props, children, onEvent) {
      final translateX = props['translateX'] is num ? (props['translateX'] as num).toDouble() : 0.0;
      final translateY = props['translateY'] is num ? (props['translateY'] as num).toDouble() : 0.0;
      final scale = props['scale'] is num ? (props['scale'] as num).toDouble() : 1.0;
      final scaleX = props['scaleX'] is num ? (props['scaleX'] as num).toDouble() : null;
      final scaleY = props['scaleY'] is num ? (props['scaleY'] as num).toDouble() : null;
      final rotation = props['rotation'] is num ? (props['rotation'] as num).toDouble() : 0.0;
      return UidlTransform(
        key: ValueKey(node.id),
        translateX: translateX,
        translateY: translateY,
        scale: scale,
        scaleX: scaleX,
        scaleY: scaleY,
        rotation: rotation,
        child: _childColumn(children),
      );
    });

    Widget buildDraggable(BuildContext context, UidlNode node, Map<String, dynamic> props, List<Widget> children, void Function(String event, [dynamic payload]) onEvent) {
      final initialX = props['x'] is num ? (props['x'] as num).toDouble() : 0.0;
      final initialY = props['y'] is num ? (props['y'] as num).toDouble() : 0.0;
      final coordinateMode = props['coordinateMode']?.toString() ?? 'absolute';
      final lockAxis = props['lockAxis']?.toString() ?? 'none';
      return UidlDraggableLayer(
        key: ValueKey(node.id),
        initialX: initialX,
        initialY: initialY,
        coordinateMode: coordinateMode,
        lockAxis: lockAxis,
        onPanStart: (payload) => onEvent('onPanStart', payload),
        onPanUpdate: (payload) => onEvent('onPanUpdate', payload),
        onPanEnd: (payload) => onEvent('onPanEnd', payload),
        child: _childColumn(children),
      );
    }
    register('DraggableLayer', buildDraggable);
    register('InteractiveCanvas', buildDraggable);

    register('VideoPlayer', (context, node, props, children, onEvent) {
      final src = props['src']?.toString() ?? '';
      final autoplay = props['autoplay'] != false;
      final muted = props['muted'] == true;
      final loop = props['loop'] == true;
      final showControls = props['showControls'] != false;
      final showLiveBadge = props['showLiveBadge'] == true;
      final title = props['title']?.toString();
      final fit = _parseBoxFit(props['fit']);
      return UidlOwnWidth(
        maxWidth: _contentWidth,
        child: UidlVideoPlayer(
          key: ValueKey(node.id),
          src: src,
          fit: fit,
          autoplay: autoplay,
          muted: muted,
          loop: loop,
          showControls: showControls,
          showLiveBadge: showLiveBadge,
          title: title,
          onPlay: () => onEvent('onPlay'),
          onPause: () => onEvent('onPause'),
        ),
      );
    });

    register('ImagePicker', (context, node, props, children, onEvent) {
      final source = props['source']?.toString() ?? 'gallery';
      final label = props['label']?.toString() ?? 'Select Image';
      final value = props['value']?.toString();
      final readOnly = props['readOnly'] == true;
      return UidlImagePicker(
        key: ValueKey(node.id),
        source: source,
        label: label,
        value: value,
        readOnly: readOnly,
        onPick: (payload) => onEvent('onPick', payload),
        onClear: () => onEvent('onClear'),
      );
    });
  }

  static Axis _parseAxis(dynamic val) {
    if (val?.toString().toLowerCase() == 'vertical') {
      return Axis.vertical;
    }
    return Axis.horizontal;
  }

  static WrapAlignment _parseWrapAlignment(dynamic val) {
    switch (val?.toString().toLowerCase()) {
      case 'end':
      case 'right':
        return WrapAlignment.end;
      case 'center':
        return WrapAlignment.center;
      case 'spacebetween':
        return WrapAlignment.spaceBetween;
      case 'spacearound':
        return WrapAlignment.spaceAround;
      case 'spaceevenly':
        return WrapAlignment.spaceEvenly;
      default:
        return WrapAlignment.start;
    }
  }

  static WrapCrossAlignment _parseWrapCrossAlignment(dynamic val) {
    switch (val?.toString().toLowerCase()) {
      case 'end':
      case 'bottom':
        return WrapCrossAlignment.end;
      case 'center':
        return WrapCrossAlignment.center;
      default:
        return WrapCrossAlignment.start;
    }
  }

  static CrossAxisAlignment _parseCrossAxisAlignment(
    dynamic val, {
    CrossAxisAlignment orElse = CrossAxisAlignment.center,
  }) {
    switch (val?.toString().toLowerCase()) {
      case 'start':
      case 'left':
        return CrossAxisAlignment.start;
      case 'end':
      case 'right':
        return CrossAxisAlignment.end;
      case 'center':
        return CrossAxisAlignment.center;
      case 'stretch':
        return CrossAxisAlignment.stretch;
      default:
        return orElse;
    }
  }

  static MainAxisAlignment _parseMainAxisAlignment(dynamic val) {
    switch (val?.toString().toLowerCase().replaceAll('-', '')) {
      case 'start':
        return MainAxisAlignment.start;
      case 'center':
        return MainAxisAlignment.center;
      case 'end':
        return MainAxisAlignment.end;
      case 'spacebetween':
        return MainAxisAlignment.spaceBetween;
      case 'spacearound':
        return MainAxisAlignment.spaceAround;
      case 'spaceevenly':
        return MainAxisAlignment.spaceEvenly;
      default:
        return MainAxisAlignment.start;
    }
  }

  static BoxFit _parseBoxFit(dynamic val) {
    switch (val?.toString().toLowerCase()) {
      case 'contain':
        return BoxFit.contain;
      case 'cover':
        return BoxFit.cover;
      case 'fill':
        return BoxFit.fill;
      case 'fitwidth':
        return BoxFit.fitWidth;
      case 'fitheight':
        return BoxFit.fitHeight;
      case 'none':
        return BoxFit.none;
      case 'scaledown':
        return BoxFit.scaleDown;
      default:
        return BoxFit.contain;
    }
  }

  static Widget _buildImagePlaceholder(String nodeId) {
    return Container(
      key: ValueKey(nodeId),
      width: 48,
      height: 48,
      decoration: BoxDecoration(
        color: Colors.grey.shade200,
        borderRadius: BorderRadius.circular(4),
      ),
      child: Icon(Icons.image_outlined, color: Colors.grey.shade400, size: 24),
    );
  }

  /// The icon called [name] in Material or in the React runtime, or `null` for one that is in neither.
  static IconData? _iconNamed(String? name) {
    if (name == null || name.isEmpty) return null;

    const iconMap = <String, IconData>{
      'home': Icons.home,
      'settings': Icons.settings,
      'search': Icons.search,
      'add': Icons.add,
      'remove': Icons.remove,
      'edit': Icons.edit,
      'delete': Icons.delete,
      'save': Icons.save,
      'cancel': Icons.cancel,
      'check': Icons.check,
      'close': Icons.close,
      'menu': Icons.menu,
      'more': Icons.more_vert,
      'more_horiz': Icons.more_horiz,
      'arrow_back': Icons.arrow_back,
      'arrow_forward': Icons.arrow_forward,
      'arrow_up': Icons.arrow_upward,
      'arrow_down': Icons.arrow_downward,
      'expand_more': Icons.expand_more,
      'expand_less': Icons.expand_less,
      'chevron_right': Icons.chevron_right,
      'chevron_left': Icons.chevron_left,
      'person': Icons.person,
      'people': Icons.people,
      'account_circle': Icons.account_circle,
      'email': Icons.email,
      'phone': Icons.phone,
      'location_on': Icons.location_on,
      'place': Icons.place,
      'storefront': Icons.storefront,
      'radar': Icons.radar,
      'sensors': Icons.sensors,
      'qr_code': Icons.qr_code,
      'directions': Icons.directions,
      'navigation': Icons.navigation,
      'discount': Icons.discount,
      'notifications': Icons.notifications,
      'favorite': Icons.favorite,
      'favorite_border': Icons.favorite_border,
      'star': Icons.star,
      'star_border': Icons.star_border,
      'share': Icons.share,
      'link': Icons.link,
      'copy': Icons.copy,
      'paste': Icons.content_paste,
      'undo': Icons.undo,
      'redo': Icons.redo,
      'refresh': Icons.refresh,
      'download': Icons.download,
      'upload': Icons.upload,
      'cloud': Icons.cloud,
      'cloud_off': Icons.cloud_off,
      'wifi': Icons.wifi,
      'wifi_off': Icons.wifi_off,
      'bluetooth': Icons.bluetooth,
      'gps': Icons.gps_fixed,
      'camera': Icons.camera_alt,
      'photo': Icons.photo,
      'image': Icons.image,
      'video': Icons.videocam,
      'music_note': Icons.music_note,
      'play': Icons.play_arrow,
      'pause': Icons.pause,
      'stop': Icons.stop,
      'skip_next': Icons.skip_next,
      'skip_previous': Icons.skip_previous,
      'volume_up': Icons.volume_up,
      'volume_down': Icons.volume_down,
      'volume_off': Icons.volume_off,
      'mute': Icons.volume_off,
      'lock': Icons.lock,
      'lock_open': Icons.lock_open,
      'visibility': Icons.visibility,
      'visibility_off': Icons.visibility_off,
      'info': Icons.info,
      'warning': Icons.warning,
      'error': Icons.error,
      'help': Icons.help,
      'help_outline': Icons.help_outline,
      'bolt': Icons.bolt,
      'battery_full': Icons.battery_full,
      'battery_empty': Icons.battery_0_bar,
      'battery_5_bar': Icons.battery_5_bar,
      'battery_3_bar': Icons.battery_3_bar,
      'battery_1_bar': Icons.battery_1_bar,
      'power': Icons.power_settings_new,
      'logout': Icons.logout,
      'login': Icons.login,
      'dashboard': Icons.dashboard,
      'analytics': Icons.analytics,
      'chart_bar': Icons.bar_chart,
      'chart_line': Icons.show_chart,
      'chart_pie': Icons.pie_chart,
      'table_chart': Icons.table_chart,
      'calendar_today': Icons.calendar_today,
      'event': Icons.event,
      'schedule': Icons.schedule,
      'timer': Icons.timer,
      'access_time': Icons.access_time,
      'folder': Icons.folder,
      'folder_open': Icons.folder_open,
      'file_present': Icons.file_present,
      'description': Icons.description,
      'note': Icons.note,
      'bookmark': Icons.bookmark,
      'bookmark_border': Icons.bookmark_border,
      'flag': Icons.flag,
      'label': Icons.label,
      'tag': Icons.tag,
      'archive': Icons.archive,
      'inbox': Icons.inbox,
      'send': Icons.send,
      'reply': Icons.reply,
      'forward': Icons.forward,
      'chat': Icons.chat,
      'comment': Icons.comment,
      'forum': Icons.forum,
      'group': Icons.group,
      'group_add': Icons.group_add,
      'badge': Icons.badge,
      'work': Icons.work,
      'business': Icons.business,
      'school': Icons.school,
      'store': Icons.store,
      'shopping_cart': Icons.shopping_cart,
      'payments': Icons.payments,
      'account_balance': Icons.account_balance,
      'savings': Icons.savings,
      'credit_card': Icons.credit_card,
      'local_shipping': Icons.local_shipping,
      'flight': Icons.flight,
      'train': Icons.train,
      'directions_car': Icons.directions_car,
      'directions_bike': Icons.directions_bike,
      'directions_walk': Icons.directions_walk,
      'map': Icons.map,
      'terrain': Icons.terrain,
      'beach_access': Icons.beach_access,
      'park': Icons.park,
      'pets': Icons.pets,
      'spa': Icons.spa,
      'fitness_center': Icons.fitness_center,
      'sports_esports': Icons.sports_esports,
      'movie': Icons.movie,
      'music': Icons.music_note,
      'palette': Icons.palette,
      'brush': Icons.brush,
      'format_paint': Icons.format_paint,
      'format_bold': Icons.format_bold,
      'format_italic': Icons.format_italic,
      'format_underline': Icons.format_underline,
      'format_list_bulleted': Icons.format_list_bulleted,
      'format_list_numbered': Icons.format_list_numbered,
      'text_fields': Icons.text_fields,
      'code': Icons.code,
      'terminal': Icons.terminal,
      'bug_report': Icons.bug_report,
      'extension': Icons.extension,
      'widgets': Icons.widgets,
      'apps': Icons.apps,
      'dashboard_customize': Icons.dashboard_customize,
      'view_list': Icons.view_list,
      'view_module': Icons.view_module,
      'grid_view': Icons.grid_view,
      'filter_list': Icons.filter_list,
      'sort': Icons.sort,
      'swap_horiz': Icons.swap_horiz,
      'swap_vert': Icons.swap_vert,
      'compare_arrows': Icons.compare_arrows,
      'tune': Icons.tune,
      'build': Icons.build,
      'construction': Icons.construction,
      'handyman': Icons.handyman,
      'science': Icons.science,
      'biotech': Icons.biotech,
      'calculate': Icons.calculate,
      'assessment': Icons.assessment,
      'trending_up': Icons.trending_up,
      'trending_down': Icons.trending_down,
      'auto_graph': Icons.auto_graph,
      'insights': Icons.insights,
      'integration_instructions': Icons.integration_instructions,
      'api': Icons.api,
      'storage': Icons.storage,
      'dns': Icons.dns,
      'developer_board': Icons.developer_board,
      'memory': Icons.memory,
      'computer': Icons.computer,
      'phone_android': Icons.phone_android,
      'tablet': Icons.tablet,
      'watch': Icons.watch,
      'desktop_mac': Icons.desktop_mac,
      'laptop': Icons.laptop,
      'router': Icons.router,
      'hub': Icons.hub,
      'sim_card': Icons.sim_card,
      'security': Icons.security,
      'verified_user': Icons.verified_user,
      'admin_panel_settings': Icons.admin_panel_settings,
      'manage_accounts': Icons.manage_accounts,
      'supervisor_account': Icons.supervisor_account,
      'gavel': Icons.gavel,
      'policy': Icons.policy,
      'gpp_good': Icons.gpp_good,
      'shield': Icons.shield,
      'shield_outlined': Icons.shield_outlined,
      'report_problem': Icons.report_problem,
      'feedback': Icons.feedback,
      'thumb_up': Icons.thumb_up,
      'thumb_down': Icons.thumb_down,
      'emoji_emotions': Icons.emoji_emotions,
      'mood': Icons.mood,
      'sentiment_satisfied': Icons.sentiment_satisfied,
      'celebration': Icons.celebration,
      'party_mode': Icons.party_mode,
      'cake': Icons.cake,
      'gift': Icons.card_giftcard,
      'local_offer': Icons.local_offer,
      'redeem': Icons.redeem,
      'card_giftcard': Icons.card_giftcard,
      'loyalty': Icons.loyalty,
      // The names of the React runtime that are not above.
      'academic_cap': Icons.school,
      'adjustments': Icons.tune,
      'arrow_left': Icons.arrow_back,
      'arrow_long_down': Icons.south,
      'arrow_long_up': Icons.north,
      'arrow_right': Icons.arrow_forward,
      'arrow_turn_down_left': Icons.subdirectory_arrow_left,
      'arrow_uturn_left': Icons.undo,
      'arrows_right_left': Icons.swap_horiz,
      'banknotes': Icons.payments,
      'beaker': Icons.science,
      'bell': Icons.notifications,
      'bell_alert': Icons.notifications_active,
      'book_open': Icons.menu_book,
      'briefcase': Icons.work,
      'building_library': Icons.account_balance,
      'building_office': Icons.business,
      'calculator': Icons.calculate,
      'calendar': Icons.calendar_today,
      'calendar_range': Icons.date_range,
      'chart_bar_square': Icons.insert_chart_outlined,
      'chat_bubble': Icons.chat_bubble_outline,
      'check_badge': Icons.verified_outlined,
      'check_circle': Icons.check_circle_outline,
      'chevron_down': Icons.expand_more,
      'chevron_up': Icons.expand_less,
      'chevron_up_down': Icons.unfold_more,
      'chevrons_left': Icons.keyboard_double_arrow_left,
      'chevrons_right': Icons.keyboard_double_arrow_right,
      'circle_stack': Icons.storage,
      'clipboard': Icons.content_paste,
      'clipboard_check': Icons.assignment_turned_in_outlined,
      'clipboard_copy': Icons.content_copy,
      'clipboard_list': Icons.assignment_outlined,
      'clock': Icons.access_time,
      'cog': Icons.settings,
      'command_line': Icons.terminal,
      'computer_desktop': Icons.desktop_windows,
      'cpu_chip': Icons.memory,
      'cube': Icons.view_in_ar,
      'cube_transparent': Icons.view_in_ar_outlined,
      'currency_dollar': Icons.attach_money,
      'cursor_arrow': Icons.near_me,
      'device_phone': Icons.smartphone,
      'document': Icons.insert_drive_file_outlined,
      'document_chart': Icons.assessment_outlined,
      'document_check': Icons.task_outlined,
      'document_plus': Icons.note_add_outlined,
      'document_search': Icons.find_in_page_outlined,
      'document_text': Icons.description_outlined,
      'duplicate': Icons.content_copy,
      'ellipsis': Icons.more_horiz,
      'envelope': Icons.mail_outline,
      'exclamation_circle': Icons.error_outline,
      'exclamation_triangle': Icons.warning_amber,
      'external_link': Icons.open_in_new,
      'eye': Icons.visibility_outlined,
      'face_smile': Icons.sentiment_satisfied_outlined,
      'film': Icons.movie_outlined,
      'filter': Icons.filter_alt_outlined,
      'fingerprint': Icons.fingerprint,
      'fire': Icons.local_fire_department,
      'globe': Icons.public,
      'hand_raised': Icons.back_hand_outlined,
      'hashtag': Icons.tag,
      'heart': Icons.favorite_border,
      'identification': Icons.badge_outlined,
      'inbox_stack': Icons.all_inbox,
      'information_circle': Icons.info_outline,
      'key': Icons.key,
      'language': Icons.translate,
      'lifebuoy': Icons.support,
      'light_bulb': Icons.lightbulb_outline,
      'list_bullet': Icons.format_list_bulleted,
      'lock_closed': Icons.lock_outline,
      'map_pin': Icons.place_outlined,
      'megaphone': Icons.campaign_outlined,
      'minus': Icons.remove,
      'moon': Icons.dark_mode_outlined,
      'newspaper': Icons.newspaper,
      'no_symbol': Icons.block,
      'numbered_list': Icons.format_list_numbered,
      'paint_brush': Icons.brush,
      'pencil': Icons.edit_outlined,
      'percent_badge': Icons.percent,
      'plus': Icons.add,
      'presentation_chart': Icons.slideshow,
      'printer': Icons.print,
      'puzzle_piece': Icons.extension_outlined,
      'question_circle': Icons.help_outline,
      'queue_list': Icons.view_agenda_outlined,
      'receipt_percent': Icons.receipt_long,
      'receipt_refund': Icons.receipt,
      'rectangle_group': Icons.dashboard_outlined,
      'rectangle_stack': Icons.layers_outlined,
      'rocket_launch': Icons.rocket_launch,
      'scale': Icons.scale,
      'scissors': Icons.content_cut,
      'server': Icons.dns_outlined,
      'shield_check': Icons.verified_user_outlined,
      'shield_exclamation': Icons.gpp_maybe_outlined,
      'shopping_bag': Icons.shopping_bag_outlined,
      'sparkles': Icons.auto_awesome,
      'square_3_stack': Icons.layers,
      'squares': Icons.grid_view,
      'squares_plus': Icons.dashboard_customize,
      'sun': Icons.light_mode_outlined,
      'swatch': Icons.palette,
      'table_cells': Icons.table_chart_outlined,
      'ticket': Icons.confirmation_number_outlined,
      'trash': Icons.delete_outline,
      'trophy': Icons.emoji_events_outlined,
      'truck': Icons.local_shipping,
      'user': Icons.person_outline,
      'user_circle': Icons.account_circle_outlined,
      'user_group': Icons.groups_outlined,
      'user_plus': Icons.person_add_alt,
      'users': Icons.people_outline,
      'variable': Icons.functions,
      'view_columns': Icons.view_column_outlined,
      'wallet': Icons.account_balance_wallet_outlined,
      'window': Icons.web_asset,
      'wrench': Icons.build_outlined,
      'x_circle': Icons.cancel_outlined,
    };

    final lowerName = name.toLowerCase().replaceAll('-', '_');
    if (iconMap.containsKey(lowerName)) {
      return iconMap[lowerName];
    }

    for (final entry in iconMap.entries) {
      if (entry.key.replaceAll('_', '') == lowerName.replaceAll('_', '')) {
        return entry.value;
      }
    }

    return null;
  }
}
