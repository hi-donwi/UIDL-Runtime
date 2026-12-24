import 'dart:math' as math;

import 'package:flutter/material.dart';

class ThemeResolver {
  static Color? parseColor(dynamic value) {
    if (value == null) return null;
    if (value is Color) return value;
    if (value is int) {
      final a = (value >> 24) & 0xFF;
      final r = (value >> 16) & 0xFF;
      final g = (value >> 8) & 0xFF;
      final b = value & 0xFF;
      return Color.fromARGB(a, r, g, b);
    }

    if (value is String) {
      String hex = value.trim();
      if (hex.startsWith('#')) {
        hex = hex.substring(1);
        int a = 0xFF;
        int r = 0;
        int g = 0;
        int b = 0;

        if (hex.length == 8) {
          a = int.tryParse(hex.substring(0, 2), radix: 16) ?? 0xFF;
          r = int.tryParse(hex.substring(2, 4), radix: 16) ?? 0;
          g = int.tryParse(hex.substring(4, 6), radix: 16) ?? 0;
          b = int.tryParse(hex.substring(6, 8), radix: 16) ?? 0;
        } else if (hex.length == 6) {
          r = int.tryParse(hex.substring(0, 2), radix: 16) ?? 0;
          g = int.tryParse(hex.substring(2, 4), radix: 16) ?? 0;
          b = int.tryParse(hex.substring(4, 6), radix: 16) ?? 0;
        } else if (hex.length == 3) {
          r = int.tryParse('${hex[0]}${hex[0]}', radix: 16) ?? 0;
          g = int.tryParse('${hex[1]}${hex[1]}', radix: 16) ?? 0;
          b = int.tryParse('${hex[2]}${hex[2]}', radix: 16) ?? 0;
        } else {
          return null;
        }

        return Color.fromARGB(a, r, g, b);
      } else if (hex.startsWith('rgba(') || hex.startsWith('rgb(')) {
        final match = RegExp(r'\d+\.?\d*').allMatches(hex).toList();
        if (match.length >= 3) {
          final r = int.tryParse(match[0].group(0)!) ?? 0;
          final g = int.tryParse(match[1].group(0)!) ?? 0;
          final b = int.tryParse(match[2].group(0)!) ?? 0;
          double a = 1.0;
          if (match.length >= 4) {
            a = double.tryParse(match[3].group(0)!) ?? 1.0;
          }
          return Color.fromRGBO(r, g, b, a);
        }
      }
    }
    return null;
  }

  /// A size of a `style` in logical pixels: a number, or a spacing class of the reference renderer
  /// (`h-14` is 56), `h-px` or `h-[40px]`. [prefix] is what the class starts with: `h`, `w` or
  /// `gap`. A responsive value is read at its `base`. Anything else is `null`.
  static double? parseDimension(dynamic value, String prefix) {
    if (value is Map) return parseDimension(value['base'], prefix);
    if (value is num) return value >= 0 && value.isFinite ? value.toDouble() : null;
    if (value is! String || !value.startsWith('$prefix-')) return null;
    final size = value.substring(prefix.length + 1);
    if (size == 'px') return 1;
    final pixels = RegExp(r'^\[(\d+(?:\.\d+)?)px\]$').firstMatch(size);
    if (pixels != null) return double.parse(pixels.group(1)!);
    final steps = RegExp(r'^\d+(?:\.\d+)?$').hasMatch(size) ? double.parse(size) : null;
    return steps == null ? null : steps * 4;
  }

  /// A `style.gap` in logical pixels. What is no size, or is below zero, is no gap.
  static double parseGap(dynamic value) => math.max(0, parseDimension(value, 'gap') ?? 0);

  /// The space on each side: a number for all, `[vertical, horizontal]`, `[top, right, bottom,
  /// left]`, or spacing classes of the reference renderer, such as `p-4` or `px-3 py-1`. [prefix]
  /// is what these start with: `p`, or `m` for a margin. A responsive value is read at its `base`.
  static EdgeInsets? parsePadding(dynamic value, {String prefix = 'p'}) {
    if (value == null) return null;
    if (value is Map) return parsePadding(value['base'], prefix: prefix);
    if (value is String) {
      final classes = value.split(RegExp(r'\s+'));
      // The class of one side wins over that of an axis, and that over the one of all sides.
      double? side(String side, String axis) => [
            for (final name in ['$prefix$side', '$prefix$axis', prefix])
              for (final each in classes) parseDimension(each, name),
          ].nonNulls.firstOrNull;
      final sides = [side('l', 'x'), side('t', 'y'), side('r', 'x'), side('b', 'y')];
      if (sides.nonNulls.isEmpty) return null;
      return EdgeInsets.fromLTRB(sides[0] ?? 0, sides[1] ?? 0, sides[2] ?? 0, sides[3] ?? 0);
    }
    if (value is num) return EdgeInsets.all(value.toDouble());
    if (value is List && value.every((side) => side is num)) {
      if (value.length == 2) {
        return EdgeInsets.symmetric(
          vertical: (value[0] as num).toDouble(),
          horizontal: (value[1] as num).toDouble(),
        );
      }
      if (value.length == 4) {
        return EdgeInsets.fromLTRB(
          (value[3] as num).toDouble(),
          (value[0] as num).toDouble(),
          (value[1] as num).toDouble(),
          (value[2] as num).toDouble(),
        );
      }
    }
    return null;
  }

  /// The style of a text. A [heading] from 1 to 6 starts from the title of that level in the
  /// theme; what [style] names wins over it.
  static TextStyle resolveTextStyle(Map<String, dynamic>? style, BuildContext context, {dynamic heading}) {
    final theme = Theme.of(context).textTheme;
    final title = switch (int.tryParse('$heading')) {
      1 => theme.headlineMedium,
      2 => theme.titleLarge,
      3 => theme.titleMedium,
      4 || 5 || 6 => theme.titleSmall,
      _ => null,
    };
    if (style == null) return title ?? theme.bodyMedium ?? const TextStyle();

    return (title ?? const TextStyle()).copyWith(
      fontSize: parseFontSize(style['fontSize']),
      fontWeight: parseFontWeight(style['fontWeight']),
      color: parseColor(style['color']),
    );
  }

  static const _fontSizes = {
    'text-xs': 12.0,
    'text-sm': 14.0,
    'text-base': 16.0,
    'text-lg': 18.0,
    'text-xl': 20.0,
    'text-2xl': 24.0,
    'text-3xl': 30.0,
    'text-4xl': 36.0,
    'text-5xl': 48.0,
    'text-6xl': 60.0,
    'text-7xl': 72.0,
    'text-8xl': 96.0,
    'text-9xl': 128.0,
  };

  static const _fontWeights = {
    'thin': FontWeight.w100,
    'extralight': FontWeight.w200,
    'light': FontWeight.w300,
    'normal': FontWeight.w400,
    'medium': FontWeight.w500,
    'semibold': FontWeight.w600,
    'bold': FontWeight.w700,
    'extrabold': FontWeight.w800,
    'black': FontWeight.w900,
  };

  /// A `style.fontSize` in logical pixels: a number, or a class of the reference renderer, such as
  /// `text-2xl` or `text-[13px]`. A responsive value is read at its `base`.
  static double? parseFontSize(dynamic value) {
    if (value is Map) return parseFontSize(value['base']);
    if (value is num) return value.toDouble();
    if (value is! String) return null;
    final pixels = RegExp(r'^text-\[(\d+(?:\.\d+)?)px\]$').firstMatch(value);
    return pixels != null ? double.parse(pixels.group(1)!) : _fontSizes[value];
  }

  /// A `style.fontWeight`: 100 to 900, a name such as `bold`, or the class of one, `font-bold`. A
  /// responsive value is read at its `base`.
  static FontWeight? parseFontWeight(dynamic value) {
    if (value is Map) return parseFontWeight(value['base']);
    final name = '$value'.replaceFirst('font-', '');
    return _fontWeights[name] ?? FontWeight.values.where((weight) => '${weight.value}' == name).firstOrNull;
  }
}
