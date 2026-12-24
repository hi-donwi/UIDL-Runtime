# uidl_flutter

Native Flutter runtime implementation for UIDL (Universal Interface Definition Language) documents, providing a native widget renderer and cross-platform semantic execution.

## Features

- **Document Parsing & Version Guard**: Parses raw JSON maps or strings into strongly typed `UidlDocument` and `UidlNode` trees, strictly enforcing UIDL spec versioning (`major.minor`).
- **Bounded Expression Language**: Canonical expression evaluator supporting arithmetic, comparison, logic, strings, arrays, and ternaries with a bounded recursion depth of 64 levels.
- **Scope & Binding Resolution**: Full support for `$bind` across `state.*`, `route.*`, `session.*`, and `data.*` scopes without platform leaks.
- **Native Widget Mapping**: Translates declarative UIDL node types into idiomatic Flutter widgets (51 types: DataTable, Chart, Dialog, Kanban, TreeView, QRCode, Barcode, etc.).
- **Action Dispatcher**: Native action execution for `sequence`, `if`, `setState`, `navigate`, `api`, `mutate`, `command`, `download`, `query`, `subscribe`, `unsubscribe`, `upload`, `confirm`, `copyToClipboard`, `showSnackbar`, `showDialog`. `validate` is accepted and does nothing yet.
- **API & Query Actions**: Built-in HTTP client and database query execution with result/error state management.
- **Theme Integration**: Convert UIDL themes to Flutter `ThemeData` and vice versa.
- **State Management**: `ChangeNotifier`-based state management with reactive UI updates.
- **Accessibility**: Semantic labels, tooltips, and ARIA support.
- **Animation**: Built-in `AnimatedSwitcher` support via `animation` prop.
- **100% Conformance Verified**: Executes the language-agnostic cross-platform test suite from `conformance/cases/**/*.json`.

## Getting Started

Add `uidl_flutter` to your `pubspec.yaml`:

```yaml
dependencies:
  uidl_flutter: ^0.4.1
```

## Usage

### Basic Rendering

```dart
import 'package:flutter/material.dart';
import 'package:uidl_flutter/uidl_flutter.dart';

void main() {
  runApp(const MyApp());
}

class MyApp extends StatelessWidget {
  const MyApp({super.key});

  @override
  Widget build(BuildContext context) {
    final doc = UidlParser.parse({
      'version': '1.0.0',
      'id': 'profile-screen',
      'name': 'User Profile',
      'state': {'counter': 0},
      'root': {
        'id': 'root',
        'type': 'Column',
        'children': [
          {
            'id': 'title',
            'type': 'Text',
            'props': {'value': 'Hello from UIDL Flutter!'},
          },
          {
            'id': 'counter_display',
            'type': 'Text',
            'props': {
              'value': {r'$bind': 'state.counter'},
            },
          },
          {
            'id': 'btn',
            'type': 'Button',
            'props': {'label': 'Increment'},
            'events': {
              'onClick': {
                'setState': {
                  'path': 'counter',
                  'value': {
                    'op': 'add',
                    'left': {r'$bind': 'state.counter'},
                    'right': {'literal': 1},
                  },
                },
              },
            },
          },
        ],
      },
    });

    return MaterialApp(
      home: Scaffold(
        appBar: AppBar(title: Text(doc.name)),
        body: UidlRenderer(document: doc),
      ),
    );
  }
}
```

### API Action

```dart
UidlRenderer(
  document: doc,
  onApi: (url, method, body, headers) async {
    final response = await http.get(Uri.parse(url));
    return jsonDecode(response.body);
  },
);
```

### Query Action

`{"query": {"target": "invoices"}}` runs the `$query` source the document declares under
`dataSources.invoices`; `params` is that query, with its bindings resolved. The rows appear under
`data.invoices`, and the status under `state.$data.invoices`.

```dart
UidlRenderer(
  document: doc,
  onQuery: (target, params) async {
    final results = await db.query(target, params);
    return results;
  },
);
```

### Mutate Action

```dart
UidlRenderer(
  document: doc,
  onMutationRequest: (request) async {
    final response = await backend.write(request.toMap());
    if (!response.ok) {
      throw ActionException(response.message, fields: response.fieldMessages);
    }
    return response.record;
  },
);
```

A failure is written to the action's `statusPath`, `errorPath` and `fieldErrorsPath`, passed to
`onError`, and shown through `onSnackbar`. An action whose handler is missing fails the same way.

### Theme Integration

```dart
final uidlTheme = {
  'primaryColor': '#2196F3',
  'secondaryColor': '#FF9800',
  'brightness': 'dark',
};

final flutterTheme = UidlThemeAdapter.toFlutterTheme(uidlTheme);

MaterialApp(
  theme: flutterTheme,
  home: UidlRenderer(document: doc),
);
```

### State Management

```dart
final state = UidlDocumentState(document: doc);

state.addListener(() {
  print('State changed: ${state.state}');
});

state.setState('counter', 42);
await state.executeAction({'setState': {'path': 'counter', 'value': 100}});
```

### Forms

A `Button` with `type: "submit"` runs the `onSubmit` of the form it is in. Any other button runs only
its own `onClick`.

```dart
{
  'id': 'task',
  'type': 'Form',
  'events': {
    'onSubmit': [
      {
        'command': {
          'name': 'task.save',
          'payload': {r'$bind': 'state.form'},
          'statusPath': 'saving',
        },
      },
    ],
  },
  'children': [
    {
      'id': 'save',
      'type': 'Button',
      'props': {
        'label': 'Save',
        'type': 'submit',
        'disabled': {
          r'$expr': {
            '==': [{'path': 'state.saving'}, {'literal': 'loading'}],
          },
        },
      },
    },
  ],
}
```

Enter in a text field presses the first submit button of its form, as in a browser, so it does nothing
while that button is disabled. A form without a submit button is sent when it has one text field. On
Android and iOS, only the last text field of a form sends it; the key of the others leaves the field.

Build a button that you register yourself in a `UidlSubmitButton`, and Enter presses it too:

```dart
registry.register('Button', (context, node, props, children, onEvent) {
  return UidlSubmitButton(
    onClick: props['disabled'] == true ? null : () => onEvent('onClick'),
    builder: (onPressed) => ElevatedButton(onPressed: onPressed, child: Text('${props['label']}')),
  );
});
```

### Spacing and text sizes

`style.gap` puts space between children, and `style.padding` around them. Both take a number of pixels
or the spacing classes of the React runtime. `style.fontSize` and `style.fontWeight` do the same for a
`Text`, and `heading` gives it the size of a title of the theme.

```dart
{
  'id': 'page',
  'type': 'Column',
  'style': {'gap': 'gap-4', 'padding': 'px-6 py-4'},
  'children': [
    {'id': 'title', 'type': 'Text', 'props': {'value': 'Tasks', 'heading': 1}},
    {'id': 'count', 'type': 'Text', 'props': {'value': '3 open'}, 'style': {'fontSize': 'text-sm'}},
  ],
}
```

### Accessibility

```dart
{
  'id': 'submit',
  'type': 'Button',
  'props': {
    'label': 'Submit',
    'semanticLabel': 'Submit form',
    'tooltip': 'Click to submit',
  },
}
```

### Image Widget

```dart
// Network image
{'type': 'Image', 'props': {'src': 'https://example.com/photo.jpg'}}

// Asset image
{'type': 'Image', 'props': {'src': 'asset://assets/logo.png'}}

// Base64 image
{'type': 'Image', 'props': {'src': 'data:image/png;base64,...'}}
```

### Slider Widget

```dart
{'type': 'Slider', 'props': {'value': 50, 'min': 0, 'max': 100}}
```

### Icon Widget

```dart
{'type': 'Icon', 'props': {'name': 'home', 'size': 24, 'color': '#FF0000'}}
```

## Widget Catalog (51 types)

- **Layout**: Column, Row, Container, Stack, Wrap, Positioned, Expanded, Flexible, AspectRatio, SafeArea, Spacer, Divider, Card, Form
- **Display**: Text, Icon, Image, Badge, Button, Chip
- **Input**: TextField, Checkbox, Switch, Slider, Select, Textarea, RadioGroup, ImagePicker
- **List**: ListView, GridView, DataTable, RefreshIndicator
- **Data**: Chart, KanbanBoard, TreeView
- **Navigation**: Sidebar, Navbar, Toolbar, PageBar
- **Overlay**: Drawer, Panel, Popover, Dialog, Snackbar
- **Media and gestures**: VideoPlayer, Transform, DraggableLayer, InteractiveCanvas
- **Code**: QRCode, Barcode, DataMatrix

## Running Tests

```bash
flutter test
```

## Running Conformance Tests

The Flutter runtime executes the shared test suite in `conformance/cases/`:

```bash
flutter test
```
