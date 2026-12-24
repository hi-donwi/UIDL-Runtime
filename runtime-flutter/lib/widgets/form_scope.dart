import 'package:flutter/widgets.dart';

/// The form a widget stands in. A `Form` node puts one around its children, and a `Button` of
/// `type: "submit"` submits the nearest. A button that a host registers itself does the same with
/// `UidlFormScope.maybeOf(context)?.submit()`, with a context from below the form.
class UidlFormScope extends InheritedWidget {
  /// Runs the `onSubmit` of the form.
  final VoidCallback submit;

  const UidlFormScope({super.key, required this.submit, required super.child});

  /// Read when the button is pressed, so it does not make the caller build again.
  static UidlFormScope? maybeOf(BuildContext context) {
    return context.getInheritedWidgetOfExactType<UidlFormScope>();
  }

  @override
  bool updateShouldNotify(UidlFormScope oldWidget) => false;
}
