import 'dart:math' as math;

/// The columns of a grid, as `gridTemplateColumns` names them in CSS.
///
/// It reads lengths in `px`, `rem`, `em` and `%`, shares in `fr`, `minmax`, `min`, `max`,
/// `fit-content` and `repeat`, also with `auto-fit` and `auto-fill`. A column as wide as its contents,
/// such as `auto`, takes a share like one of `1fr`.
class UidlGridColumns {
  /// More columns than fit on any screen, and longer than any list of them. A document could ask for
  /// so many that the app stops.
  static const _most = 100;
  static const _longest = 1000;

  final List<_Column> _columns;

  /// The columns that are there as many times as there is room for, after [_before] of the others.
  final List<_Column> _repeated;
  final int _before;

  /// Whether the columns without a cell leave their room to the others.
  final bool _isFitted;

  const UidlGridColumns._(this._columns, [this._repeated = const [], this._before = 0, this._isFitted = false]);

  /// Two of the same width, for a grid whose document names none.
  static const two = UidlGridColumns._([_Column(_none, flex: 1), _Column(_none, flex: 1)]);

  /// The columns of [css], or `null` where it is something else or something this does not read.
  static UidlGridColumns? parse(Object? css) {
    if (css is! String || css.length > _longest) return null;
    final columns = <_Column>[];
    var repeated = const <_Column>[];
    var before = 0;
    var isFitted = false;
    for (final part in _split(css.toLowerCase(), ' ')) {
      final repeat = _arguments(part, 'repeat');
      if (repeat != null && repeat.length != 2) return null;
      final read = [for (final each in repeat == null ? [part] : _split(repeat[1], ' ')) _Column.parse(each)];
      final named = read.nonNulls.toList();
      if (named.isEmpty || named.length < read.length) return null;

      final times = repeat?.first ?? '1';
      if (times == 'auto-fit' || times == 'auto-fill') {
        // How many there is room for is only known where each has a width to start from.
        if (repeated.isNotEmpty || named.any((column) => !column.hasLength)) return null;
        repeated = named;
        before = columns.length;
        isFitted = times == 'auto-fit';
      } else {
        final count = int.tryParse(times) ?? 0;
        if (count < 1) return null;
        for (var i = 0; i < count && columns.length < _most; i++) {
          columns.addAll(named);
        }
      }
    }
    return columns.isEmpty && repeated.isEmpty ? null : UidlGridColumns._(columns, repeated, before, isFitted);
  }

  /// The columns that the classes of a `style.display` name for a screen of [screenWidth], such as
  /// `grid grid-cols-1 md:grid-cols-3`.
  static UidlGridColumns? ofClasses(Object? display, double Function() screenWidth) {
    final classes = switch (display) {
      final String classes => _split(classes, ' '),
      final Map<dynamic, dynamic> responsive => [
          for (final MapEntry(:key, :value) in responsive.entries)
            for (final name in _split('$value', ' ')) key == 'base' ? name : '$key:$name',
        ],
      _ => const <String>[],
    };
    final counts = <double, int>{
      for (final name in classes)
        if (_class.firstMatch(name) case final match?) ?_screens[match[1]]: int.parse(match[2]!),
    };
    if (counts.isEmpty) return null;
    final width = screenWidth();
    final from = counts.keys.where((least) => least <= width).fold(-1.0, math.max);
    // Below the first of them there is one column.
    return parse('repeat(${counts[from] ?? 1}, minmax(0, 1fr))');
  }

  static final _class = RegExp(r'^(?:(\w+):)?grid-cols-(\d{1,3})$');

  /// The least width of the screen for the classes with each prefix.
  static const _screens = {null: 0.0, 'sm': 640.0, 'md': 768.0, 'lg': 1024.0, 'xl': 1280.0, '2xl': 1536.0};

  /// The width of each column in a grid of [width], with [spacing] between them and [cells] in it.
  /// Columns that ask for more than there is get less, so that none is past the edge.
  List<double> widths(double width, double spacing, int cells) {
    final columns = _columnsIn(width, spacing, cells);
    final room = math.max(0.0, width - spacing * (columns.length - 1));
    final least = [for (final column in columns) column.least(width)];
    var free = room - least.sum;
    if (free <= 0) return [for (final each in least) each == 0 ? 0 : each * room / least.sum];

    // Up to their greatest width first, by the same amount each. What is left is for the shares.
    final widths = [...least];
    final growth = {
      for (final (index, column) in columns.indexed)
        if (column.most case final most?) index: math.max(0.0, most(width) - least[index]),
    };
    final growing = growth.keys.toList()..sort((a, b) => growth[a]!.compareTo(growth[b]!));
    for (final (done, index) in growing.indexed) {
      final more = math.min(growth[index]!, free / (growing.length - done));
      widths[index] += more;
      free -= more;
    }

    // A column whose least width is more than its share keeps that, and the others share the rest.
    double perShare(int index) => least[index] / columns[index].flex;
    final sharing = [
      for (final (index, column) in columns.indexed)
        if (column.most == null) index,
    ]..sort((a, b) => perShare(b).compareTo(perShare(a)));
    free += [for (final index in sharing) least[index]].sum;
    var shares = [for (final index in sharing) columns[index].flex].sum;
    for (final index in sharing) {
      final flex = columns[index].flex;
      final share = free * flex / math.max(1, shares);
      if (share >= least[index]) {
        widths[index] = share;
      } else {
        free -= least[index];
        shares -= flex;
      }
    }
    return widths;
  }

  List<_Column> _columnsIn(double width, double spacing, int cells) {
    if (_repeated.isEmpty) return _columns;
    double taken(List<_Column> columns) =>
        [for (final column in columns) math.max(1.0, column.length(width)) + spacing].sum;
    // A hair more, for widths that fit exactly but not in the arithmetic of a computer.
    final times = (width + spacing - taken(_columns)) / taken(_repeated) + 1e-9;
    var count = times.clamp(1, _most / _repeated.length).floor() * _repeated.length;
    if (_isFitted) count = math.min(count, math.max(1, cells - _before));
    return [
      ..._columns.take(_before),
      for (var i = 0; i < count; i++) _repeated[i % _repeated.length],
      ..._columns.skip(_before),
    ];
  }
}

/// A length in a grid of the width it is given.
typedef _Length = double Function(double width);

double _none(double width) => 0;

class _Column {
  final _Length least;

  /// The greatest width, or `null` for a column that takes a share of what is left.
  final _Length? most;

  /// The share, where it takes one.
  final double flex;

  const _Column(this.least, {this.most, this.flex = 0});

  static const _ofContents = {'auto', 'min-content', 'max-content'};

  static _Column? parse(String css) {
    if (_arguments(css, 'minmax') case final range?) {
      if (range.length != 2) return null;
      final least = _ofContents.contains(range[0]) ? _none : _length(range[0]);
      final most = least == null ? null : parse(range[1]);
      return most == null ? null : _Column(least!, most: most.most, flex: most.flex);
    }
    if (_arguments(css, 'fit-content') case [final most]) {
      final length = _length(most);
      return length == null ? null : _Column(_none, most: length);
    }
    if (_ofContents.contains(css)) return const _Column(_none, flex: 1);
    if (_number(css, 'fr') case final share?) {
      return share > 0 ? _Column(_none, flex: share) : const _Column(_none, most: _none);
    }
    final length = _length(css);
    return length == null ? null : _Column(length, most: length);
  }

  /// Whether it names a length, so its width does not only follow from the other columns.
  bool get hasLength => most != null || least != _none;

  double length(double width) => math.max(least(width), most?.call(width) ?? 0);
}

_Length? _length(String css) {
  for (final (name, pick) in const [('min', math.min<double>), ('max', math.max<double>)]) {
    if (_arguments(css, name) case final arguments?) {
      final lengths = arguments.map(_length).nonNulls.toList();
      if (lengths.isEmpty || lengths.length < arguments.length) return null;
      return (width) => lengths.map((length) => length(width)).reduce(pick);
    }
  }
  if (css == '0') return (_) => 0;
  for (final (unit, pixels) in const [('px', 1), ('rem', 16), ('em', 16)]) {
    if (_number(css, unit) case final count?) return (_) => count * pixels;
  }
  if (_number(css, '%') case final percent?) return (width) => width * percent / 100;
  return null;
}

/// The number before [unit], or `null` where [css] is something else.
double? _number(String css, String unit) =>
    RegExp('^\\d*\\.?\\d+${RegExp.escape(unit)}\$').hasMatch(css)
        ? double.parse(css.substring(0, css.length - unit.length))
        : null;

/// What is between the brackets of the function [name], or `null` where [css] is something else.
List<String>? _arguments(String css, String name) =>
    css.startsWith('$name(') && css.endsWith(')') ? _split(css.substring(name.length + 1, css.length - 1), ',') : null;

/// The parts of [css] between each [separator] that is not inside brackets.
List<String> _split(String css, String separator) {
  final parts = <String>[];
  var depth = 0;
  var start = 0;
  final text = css.replaceAll(RegExp(r'\s+'), ' ');
  for (var i = 0; i <= text.length; i++) {
    final at = i < text.length ? text[i] : separator;
    if (at == '(') depth++;
    if (at == ')') depth--;
    if (i < text.length && (at != separator || depth > 0)) continue;
    final part = text.substring(start, i).trim();
    if (part.isNotEmpty || separator != ' ') parts.add(part);
    start = i + 1;
  }
  return parts;
}

extension on Iterable<double> {
  double get sum => fold(0, (sum, each) => sum + each);
}
