import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

/// The form a widget stands in. A `Form` node puts one around its children, and a `Button` of
/// `type: "submit"` submits the nearest. A button that a host registers itself does the same as a
/// [UidlSubmitButton].
class UidlFormScope extends InheritedWidget {
  /// Runs the `onSubmit` of the form.
  final VoidCallback submit;

  const UidlFormScope({super.key, required this.submit, required super.child});

  /// Read when the button is pressed, so it does not make the caller build again.
  static UidlFormScope? maybeOf(BuildContext context) {
    return context.getInheritedWidgetOfExactType<UidlFormScope>();
  }

  /// Does what Enter does in a text field of a form in a browser: it presses the first submit
  /// button, and nothing when that one is disabled. A form without such a button is submitted when
  /// [field] is its only text field of one line.
  ///
  /// The keyboard of a phone has this key to leave a field, so there only the last text field of
  /// the form submits it. [field] is the context of the text field.
  static void pressEnter(BuildContext field) {
    final form = field.getElementForInheritedWidgetOfExactType<UidlFormScope>();
    if (form == null) return;

    Element? button;
    var isPastField = false;
    var hasOther = false;
    var hasNext = false;
    void visit(Element element) {
      final widget = element.widget;
      if (element == field) {
        isPastField = true;
      } else if (widget is UidlSubmitButton) {
        button ??= element;
      } else if (widget is EditableText) {
        if (widget.maxLines == 1) hasOther = true;
        if (isPastField && !widget.readOnly) hasNext = true;
      } else if (widget is! UidlFormScope) {
        element.visitChildren(visit);
      }
    }

    form.visitChildren(visit);
    if (hasNext && _isPhone) return;

    final first = button;
    if (first != null) {
      (first.widget as UidlSubmitButton).press(first);
    } else if (!hasOther) {
      (form.widget as UidlFormScope).submit();
    }
  }

  static bool get _isPhone => switch (defaultTargetPlatform) {
        TargetPlatform.android || TargetPlatform.iOS || TargetPlatform.fuchsia => true,
        TargetPlatform.linux || TargetPlatform.macOS || TargetPlatform.windows => false,
      };

  @override
  bool updateShouldNotify(UidlFormScope oldWidget) => false;
}

/// A button that submits the form it is in, also when Enter is pressed in a text field of it.
class UidlSubmitButton extends StatelessWidget {
  /// Runs before the form is submitted. A button without it is disabled.
  final VoidCallback? onClick;

  /// Builds the button, with what a press on it runs.
  final Widget Function(VoidCallback? onPressed) builder;

  const UidlSubmitButton({super.key, required this.onClick, required this.builder});

  /// Presses the button, whose own context is [context].
  void press(BuildContext context) {
    final onClick = this.onClick;
    if (onClick == null) return;
    onClick();
    UidlFormScope.maybeOf(context)?.submit();
  }

  @override
  Widget build(BuildContext context) => builder(onClick == null ? null : () => press(context));
}
