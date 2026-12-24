import 'package:flutter/material.dart';

import 'flex.dart';
import 'form_scope.dart';

/// A stable, controlled text field that maintains its [TextEditingController]
/// across builds without dropping keyboard focus or resetting cursor position.
class UidlTextField extends StatefulWidget {
  final String nodeId;
  final String value;
  final String? label;
  final String? placeholder;
  final bool obscureText;
  final bool readOnly;
  final bool enabled;
  final int maxLines;
  final void Function(String) onChanged;

  const UidlTextField({
    super.key,
    required this.nodeId,
    required this.value,
    this.label,
    this.placeholder,
    this.obscureText = false,
    this.readOnly = false,
    this.enabled = true,
    this.maxLines = 1,
    required this.onChanged,
  });

  @override
  State<UidlTextField> createState() => _UidlTextFieldState();
}

class _UidlTextFieldState extends State<UidlTextField> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.value);
  }

  @override
  void didUpdateWidget(covariant UidlTextField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.value != _controller.text) {
      final oldSelection = _controller.selection;
      _controller.text = widget.value;
      if (oldSelection.isValid && oldSelection.end <= widget.value.length) {
        _controller.selection = oldSelection;
      } else {
        _controller.selection = TextSelection.collapsed(offset: widget.value.length);
      }
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final maxLines = widget.obscureText ? 1 : widget.maxLines;
    return TextField(
      controller: _controller,
      decoration: InputDecoration(
        labelText: widget.label ?? widget.placeholder,
        hintText: widget.label == null ? null : widget.placeholder,
      ),
      maxLines: maxLines,
      obscureText: widget.obscureText,
      readOnly: widget.readOnly,
      enabled: widget.enabled,
      onChanged: widget.onChanged,
      // In a field of more lines, Enter starts a new line.
      onSubmitted: maxLines == 1 ? (_) => UidlFormScope.pressEnter(context) : null,
    );
  }
}

/// A field below its label, for a widget that shows none itself.
class UidlLabelled extends StatelessWidget {
  final String? label;
  final Widget child;

  const UidlLabelled({super.key, required this.label, required this.child});

  @override
  Widget build(BuildContext context) {
    final label = this.label;
    if (label == null) return child;
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(label, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
        child,
      ],
    );
  }
}

/// A checkbox with its label behind it, which can be pressed too.
class UidlCheckbox extends StatelessWidget {
  final String? label;
  final Checkbox checkbox;

  const UidlCheckbox({super.key, required this.label, required this.checkbox});

  @override
  Widget build(BuildContext context) {
    final label = this.label;
    if (label == null) return checkbox;
    return MergeSemantics(
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        excludeFromSemantics: true,
        onTap: () => checkbox.onChanged?.call(checkbox.value != true),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [checkbox, Flexible(child: Text(label))],
        ),
      ),
    );
  }
}

/// A short status on a colour of its own, beside what it is about.
class UidlBadge extends StatelessWidget {
  /// One of the names in [_colors]. Any other is gray.
  final String? color;

  /// Whether it is the smaller one, for the status of a row or a document.
  final bool isPill;
  final Color? background;
  final EdgeInsets? padding;
  final TextStyle? style;

  /// A mark before the [child], in the color of its text.
  final IconData? icon;
  final Widget child;

  const UidlBadge({
    super.key,
    this.color,
    this.isPill = false,
    this.background,
    this.padding,
    this.style,
    this.icon,
    required this.child,
  });

  /// The shades 200, 700 and 800 that the reference renderer uses: 200 with a text of 700 in a light
  /// theme, and 800 with a text of 200 in a dark one.
  static const _colors = {
    'gray': (Color(0xFFE5E7EB), Color(0xFF364153), Color(0xFF1E2939)),
    'orange': (Color(0xFFFFD6A7), Color(0xFFCA3500), Color(0xFF9F2D00)),
    'green': (Color(0xFFB9F8CF), Color(0xFF008236), Color(0xFF016630)),
    'red': (Color(0xFFFFC9C9), Color(0xFFC10007), Color(0xFF9F0712)),
    'yellow': (Color(0xFFFFF085), Color(0xFFA65F00), Color(0xFF894B00)),
    'blue': (Color(0xFFBEDBFF), Color(0xFF1447E6), Color(0xFF193CB8)),
    'indigo': (Color(0xFFC6D2FF), Color(0xFF432DD7), Color(0xFF372AAC)),
    'pink': (Color(0xFFFCCEE8), Color(0xFFC6005C), Color(0xFFA3004C)),
    'purple': (Color(0xFFE9D4FF), Color(0xFF8200DB), Color(0xFF6E11B0)),
    'teal': (Color(0xFF96F7E4), Color(0xFF00786F), Color(0xFF005F5A)),
  };

  @override
  Widget build(BuildContext context) {
    final (light, strong, dark) = _colors[color] ?? _colors['gray']!;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final textStyle = TextStyle(
      color: isDark ? light : strong,
      fontSize: isPill ? 12 : null,
      fontWeight: isPill ? FontWeight.w500 : null,
    ).merge(style);
    // Where the parent sets the size, as a list does, the badge keeps its own.
    return Align(
      alignment: AlignmentDirectional.topStart,
      widthFactor: 1,
      heightFactor: 1,
      child: Container(
        padding: padding ??
            (isPill
                ? const EdgeInsets.symmetric(horizontal: 6, vertical: 2)
                : const EdgeInsets.symmetric(horizontal: 8, vertical: 4)),
        decoration: BoxDecoration(
          color: background ?? (isDark ? dark : light),
          borderRadius: BorderRadius.circular(6),
        ),
        child: DefaultTextStyle.merge(
          style: textStyle,
          child: switch (icon) {
            null => child,
            final icon => UidlRow(
                mainAxisSize: MainAxisSize.min,
                spacing: 4,
                children: [Icon(icon, size: 14, color: textStyle.color), child],
              ),
          },
        ),
      ),
    );
  }
}

/// A wrapper for [Positioned] that falls back gracefully to [Container]
/// when rendered outside of a [Stack] (e.g. during isolated catalog testing).
class UidlPositioned extends StatelessWidget {
  final double? top;
  final double? bottom;
  final double? left;
  final double? right;
  final double? width;
  final double? height;
  final Widget child;

  const UidlPositioned({
    super.key,
    this.top,
    this.bottom,
    this.left,
    this.right,
    this.width,
    this.height,
    required this.child,
  });

  @override
  Widget build(BuildContext context) {
    final hasStackParent = context.findAncestorWidgetOfExactType<Stack>() != null;
    if (!hasStackParent) {
      return SizedBox(
        width: width,
        height: height,
        child: child,
      );
    }
    return Positioned(
      top: top,
      bottom: bottom,
      left: left,
      right: right,
      width: width,
      height: height,
      child: child,
    );
  }
}

/// An [Expanded] in a [UidlRow], and just its [child] elsewhere. A column has no height to share
/// when it scrolls.
class UidlExpanded extends StatelessWidget {
  final int flex;
  final Widget child;

  const UidlExpanded({
    super.key,
    this.flex = 1,
    required this.child,
  });

  @override
  Widget build(BuildContext context) {
    if (!UidlRow.isAround(context)) return child;
    return Expanded(
      flex: flex > 0 ? flex : 1,
      child: child,
    );
  }
}

/// A [Flexible] in a [UidlRow], and just its [child] elsewhere.
class UidlFlexible extends StatelessWidget {
  final int flex;
  final FlexFit fit;
  final Widget child;

  const UidlFlexible({
    super.key,
    this.flex = 1,
    this.fit = FlexFit.loose,
    required this.child,
  });

  @override
  Widget build(BuildContext context) {
    if (!UidlRow.isAround(context)) return child;
    return Flexible(
      flex: flex > 0 ? flex : 1,
      fit: fit,
      child: child,
    );
  }
}
