## Unreleased

* `command.fieldErrorsPath` receives the field errors of a refused command, as `mutate.fieldErrorsPath` does.
* **Components take parameters** and have variants (ADR-0029). A definition declares `params` and `variants`, an instance gives `args`, and the nodes inside read them as `param.<name>`: a prop, a condition, the rows of a `repeat`, or the actions of an event. `UidlDocument.components` holds each definition as a `UidlDefinition`, which is a `UidlNode` with `params` and `variants`.
* `param` is a scope of a binding now. An item of a `repeat` that a document calls `param` is read as `local.param`, and no longer as `param`.
* A document whose actions grow too large, because components pass them on twice, is refused with the code `RENDER`.

## 0.7.0

Rows, bars and columns place their children where the document says, and icons have the names of the React runtime.
Code written for 0.6.0 compiles as it is, but a page whose style names an alignment looks different, as in the React
runtime. Check the headers and bars of your pages: a button that stood next to the title may now stand at the other end.

* **Alignment**: a `Row`, `Navbar`, `Toolbar` and `Column` read `justifyContent` and `alignItems` from their style. They ignored both, so the button of a header stood next to its title and not at the other end. `mainAxisAlignment` and `crossAxisAlignment` in the props still come first. A responsive value is read at its `base`. With `stretch` a child keeps its own size and starts at the edge.
* **Column** with `alignItems` of `center` or `end` is as wide as its parent, so that its children stand in the middle or at the end of the page. In a `Row` or a `Wrap` it is as wide as its widest child.
* **mainAxisAlignment** takes `center` and `spaceEvenly` too. Both started at the edge.
* **Badge** shows the icon that its `iconName` names, before its label.
* **Icons** have the names of the React runtime too, such as `check-circle` or `building-office`. Those that Material calls otherwise were a question mark.

## 0.6.0

Rows fit narrow screens, a badge has its own room, and a grid has the columns its document names, with
cells as high as their contents. Code written for 0.5.0 compiles as it is, but a page with a grid, a
badge or a full row looks different. Check these pages on a phone and on a wide screen.

A test that looks for a row or a column of a document with `find.byType` needs `find.bySubtype<Row>()` or
`find.bySubtype<Column>()`, because these are now subclasses. One that looks for a `GridView` needs the
key of its node, because it is no longer that widget.

* **Rows** (`Row`, `Navbar`, `Toolbar` and `PageBar`) keep their children inside them. Where these do not fit beside each other, the widest get less room, so a long text goes on below instead of past the edge of the screen. A text gives way before the label of a button. A row whose children fit looks as before.
* **In a row**, a `TextField`, `Textarea`, `ListView`, `GridView`, `Chart`, `KanbanBoard`, `AspectRatio` and `VideoPlayer` are shown. They failed there, which could leave the whole page empty. A field is 240 pixels wide and the others are 320, or less where the row has less room.
* **Expanded and Flexible** share the room that the other children of a row leave. They were only as wide as their child. In a `Column` they still are only as high as their child.
* **Badge** has its own room. It was drawn over what stood beside it, and one with children was a red dot on the first of them. It is now a box around its `label` or its children, in the `color` it names, with the smaller `pill` as `variant`, as in the React runtime. Without a `color` it is gray, where every badge was red. A page with badges takes more room than before. A `label` together with a child is still a mark on that child, such as a count on an icon.
* **GridView** has rows as high as their highest cell, and the other cells of the row fill it, as in the React runtime. Every cell was a square, so longer contents ran over what was below them on a phone, and a wide screen had large empty spaces. A cell without contents has no height now.
* **GridView** has the columns its document names, where it always had two. It reads the `gridTemplateColumns` in `props.style`, such as `repeat(auto-fit, minmax(220px, 1fr))` or `1fr 1.4fr`, or else the classes in `style.display`, such as `grid-cols-1 md:grid-cols-3`. A document that names none, or something that is not read, still has two. Columns that together are wider than the grid get less room, so none is past the edge. A document that asks for three columns on every screen has them on a phone too, as in the React runtime; `auto-fit` gives it as many as fit.
* **Spacer** without a size takes no room in a `Column`, `Card` or other column whose height is open, as in a page that scrolls. It failed there.
* **Stack** whose children are all `Positioned` is at most 320 pixels wide and high where nothing else limits it. It failed there.

## 0.5.0

The spaces and text sizes that a document names are applied. Code written for 0.4.1 compiles as it is,
but a page that names them takes more room than before. Check a `Row`, `Navbar` or `Toolbar` that only
just fitted a narrow screen; a `Wrap` puts what does not fit on the next line.

* **Spacing**: `style.gap` puts space between the children of a `Column`, `Row`, `Container`, `Card`, `Panel`, `Form`, `GridView`, `Sidebar`, `Navbar` and `Toolbar`. `style.padding`, or `padding` in the props, puts space around the children of these and of a `ListView`, and around a `Text`. Both take a number of pixels or the classes that documents use, such as `gap-4`, `p-4` or `px-3 py-1`, and so does a `margin` where it was read. These were ignored, except a padding in numbers on a `Container`, `Card` or `Panel`.
* **Text sizes**: a `Text` with a `heading` from 1 to 6 has the size of a title of the theme. `style.fontSize` takes classes such as `text-2xl`, and `style.fontWeight` takes 100 to 900, a name, or a class such as `font-semibold`.
* A responsive value of these, such as `{"base": "p-2", "md": "p-6"}`, is read at its `base`.
* The login example has equal space on both sides, and its button reads "Sign in".

## 0.4.1

Forms look and work more as they do in the React runtime. Code written for 0.4.0 compiles as it is. A
screen may look different, because a `Column` and a `Container` no longer centre their children.

* **Labels**: a `Checkbox`, a `Select` and a `RadioGroup` show their `label`, as in the React runtime. They showed none. A press on the label of a `Checkbox` turns it on or off, and a screen reader reads the label with the field.
* **TextField and Textarea** with a `label` and a `placeholder` show both. They showed only the `placeholder`.
* **Select** shows its `placeholder` while nothing is chosen, and reads `optionValueKey` and `optionLabelKey`, so the rows of a lookup have their text.
* **Column and Container** place their children from the left edge, as the React runtime does. They centred them, so a `Select` or a `Checkbox` of a form stood in the middle below text fields of the full width. A `Column` that has to stay centred gets `crossAxisAlignment: "center"`.
* **Enter** in a text field sends its form: it presses the first submit button, and does nothing while that is disabled. On Android and iOS only the last text field of a form does this. `UidlSubmitButton` gives the same to a button that a host registers itself.

## 0.4.0

The runtime now follows the specification as the React, Android and Rust runtimes do. Code written for
0.3.0 compiles as it is. A document or a host may have to change for these:

* An item of a repeat has another id, and with it another `ValueKey`: `<id>-repeat-<index>`.
* An action whose handler is missing now fails, where it did nothing. A failure is reported through the document or `onSnackbar`, and thrown when neither can report it.
* An empty list or object counts as true in a condition.
* A `Button` obeys `disabled` and `enabled`.
* `UidlErrorCodes.invalidDocument` is `DOCUMENT_VALIDATION`, and `unknownComponent` is `UNSUPPORTED_COMPONENT`.
* A document that shows more than 100,000 nodes is refused, unless the host sets a higher `maxRenderedNodes`.

### All changes

* **The nodes a document shows** follow the specification (`spec/semantics/rendering.md`), as on the other runtimes: `definitions` with `componentId`, `slots`, `repeat.itemName` with the row under `local`, the document's `state`, and the rows of a node's `dataSource`. The earlier names (`initialState`, `components`, `repeat.as`, `repeat.index`, the row outside of `local`) are still read.
* **Changed ids**: an item of a repeat has the id `<id>-repeat-<index>`. It was `<id>_<index>`. A test that finds an item by its `ValueKey` needs the new one.
* **Changed layout**: a `Row`, `Column`, `Wrap`, `Stack`, `ListView` or `GridView` lays out the items of a repeat beside its other children. They were in a column of their own, also inside a row, and a repeated `Positioned` in a `Stack` failed. A hidden node leaves no empty box, so it takes no `spacing`.
* **Changed conditions**: an empty list or object counts as true, and `NaN` as false, as `expressions.md` says.
* **Expressions** follow the specification (`expressions.md`), as on the other runtimes: the aggregates `sum`, `avg` and `count`; `true`, `null` and empty text read as a number; a missing value is not equal to `null`; and an expression nested too deep gives nothing as a whole.
* **Whole numbers**: `10 / 2` gives `5` and shows as `5`. It gave `5.0`.
* **Earlier names**: the operators `ne` and `ternary`, `condition` for the `test` of an `if`, and `right` or `left` for the `v` of a `not` are still read. No version of the specification has them and no other runtime reads them, so write `neq`, `if`, `test` and `v`.
* **Bindings**: a scope without a path (`state`) and a position written as `01` lead to nothing.
* **State paths**: `state.` alone is refused with `INVALID_STATE`, as an empty path is.
* **setState into a list** (`rows.1.done`) changes that item. It replaced the whole list with a map that held only the new value. A key that is no place in the list is refused with `INVALID_STATE`.
* **Payloads**: a key whose binding leads to nothing is left out of a `payload`, a `body` of parameters and a query. It was sent as `null`, which a host can take for a value to write.
* **setState** writes a map or a list as it is. A map without an operator was written as `null`.
* **Error codes**: a document that is not valid is refused with `DOCUMENT_VALIDATION`, the code of the specification. It was `INVALID_DOCUMENT`. `UidlErrorCodes.invalidDocument` and `unknownComponent` keep their names.
* **DataTable** shows one page at a time (`paginate`, `pageSizes`), and says so when it has no rows. It built every row. A table with fewer rows than the first page size, 50 by default, has no controls.
* **A new document is shown**: `UidlRenderer` takes a new document, `context`, session, route, data and handlers. It kept what it was first given. The same document, also as an equal copy, keeps its state; another `id` or other initial state starts over.
* **State stays with its widget** when a node before it appears or disappears.
* **The document is not written to**: a `setState` to a nested path changed the maps of the document itself, and failed for a constant one.
* **`renderNodes`** gives the nodes a document shows as a tree of `RenderedNode`, without building widgets.
* **`maxRenderedNodes`** on `UidlRenderer`: a document that shows more nodes, 100,000 by default, throws `RENDER` when it is built.
* **Card and Chip**: `Card` renders a Material card with a padding and a corner radius of 12 by default, and an ink response when the node handles `onClick`. `Chip` renders an `ActionChip` whose `onClick` carries its `value`, or its label. Both are native to Flutter: the React runtime has no `Card` or `Chip`.
* **Container**: `width`, `height`, `borderRadius`, `borderColor` and `borderWidth`, and an ink response for `onClick`.
* **Button**: the `outline`, `text` and `tonal` variants; children in place of the label; `onClick` carries the `payload` or `value` prop.
* **Form**: a `Button` with `type: "submit"` runs the `onSubmit` of the form it is in, after its own `onClick`. `onSubmit` never ran. A button that a host registers itself submits with `UidlFormScope.maybeOf(context)?.submit()`.
* **Checkbox and Switch** show `checked`, as in the React runtime, so they can be turned off again and a form sends what they show. They read only `value`, which still works.
* **Changed buttons**: a `Button` with `disabled: true` or `enabled: false` is shown as disabled and does nothing. It ran its `onClick`.
* **Panel**: `elevation`, `color` or `backgroundColor`, `margin` and `padding`.
* **Command Action**: reads the spec's `{"command": {"name": ..., "payload": ...}}` and resolves `$bind` and `$expr` in both against the event. The `command` and `params` keys it read before still work.
* **Mutate Action**: a `mutate` with `operation` and `collection`, as the spec writes it, goes to the new `onMutationRequest` handler as a `MutationRequest`. The `mutation` and `payload` shape still goes to `onMutate`.
* **Deprecated**: `onMutate`, on `UidlRenderer`, `UidlDocumentState`, `UidlRenderContext` and `ActionDispatcher`. It receives only the `mutation` and `payload` shape, which the schema does not allow; a `mutate` as the spec writes it goes to `onMutationRequest`. `onMutate` still works in this release, and goes in a later one (ADR-0024).
* **Results and failures**: `mutate`, `command` and `download` write `statusPath`, `errorPath` and `resultPath` (`mutate` also `fieldErrorsPath`) and run `onSuccess` or `onError`. A host throws `ActionException` to give a failure a code and messages for fields.
* **Query Action**: runs the `$query` source the document declares for its `target`, and writes its lifetime into `state.$data.<target>` and its rows into `data.<target>`. A `query` with `params` or `resultPath` still runs without a declared source.
* **Other actions**: `api` writes `dataSource`; `download` and `api` resolve their address against the event; `navigate` takes `{"name": ..., "params": ...}` and a bound route; `showDialog` shows `content`; `setState` with a `null` value takes the event's value.
* **Changed behaviour**: an action refused for a missing handler, or failed by the host, is now reported through its paths, `onError` and `onSnackbar`, and thrown (`RUNTIME` for a refusal) only when none of them can report it. A state path that is empty, writes `state.$data`, or names `__proto__`, `constructor` or `prototype` throws `INVALID_STATE` before anything is written. A `query` for an undeclared target is refused, and `navigate` ignores an empty route.
* **Data adapters**: `InMemoryDataAdapter`, and `HttpDataAdapter`, which throws a `ProblemDetailsException` for an RFC 9457 answer.
* **SseStreamAdapter**: reads server-sent events as a stream of maps.
* **Themes**: `UidlPresets` holds the four presets of the specification as `UidlThemePreset`. `ThemeTokens` and `ThemeTokenResolver` read theme tokens as the other runtimes do.
* **Spacer**: keeps a height or width given in `style` (`h-14`, a number of pixels) or in `props`, as a fixed box. It ignored both, so the two example documents did not lay out.
* **Icons**: `place`, `storefront`, `radar`, `sensors`, `qr_code`, `directions`, `navigation`, `discount`.
* **Current Flutter APIs**: the tests read colour channels through `Color.r`, `g`, `b` and `a`. `RadioListTile` keeps `groupValue` and `onChanged`, which Flutter deprecates, until the runtime moves to `RadioGroup`.

## 0.3.0

* **Real-Time Streaming Subscriptions**: Added declarative `subscribe` and `unsubscribe` actions supporting continuous SSE and WebSocket event streams.
* **Flexible State Mutation Modes**: Stream payload updates support `replace` (default scalar/object replace), `merge` (dictionary patch merge for metrics/status), and `append` (event history/live chat list) with optional `maxItems` truncation.
* **Declarative Lifecycle & Event Handlers**: Stream event-driven sub-actions (`onData`, `onError`) with full `event.*` scope resolution, plus dedicated `errorPath` reporting.
* **Leak-Free Subscription Management**: Centralized `StreamSubscription` lifecycle tracking with automated disposal across `ActionDispatcher`, `UidlRenderContext`, `UidlDocumentState`, and `UidlRenderer`.
* **Host Seam Hooks**: Exposed `onSubscribe` and `onUnsubscribe` handlers across document state and renderer widgets.
* **Quality Assurance**: 177/177 passing tests across action dispatcher, subscription manager, document state, and live widget rendering suites.

## 0.2.0

* **Layout Primitives**: Added `Wrap`, `Positioned`, `Expanded`, `Flexible`, `AspectRatio`, `SafeArea`, and `RefreshIndicator` with defensive parent-context fallbacks.
* **Input Stability**: Persistent `TextEditingController` cache with stable cursor and focus retention during rapid state emissions.
* **Interactive Canvas**: Introduced `UidlTransform` (affine translation, scale, rotation) and `UidlDraggableLayer` / `UidlInteractiveCanvas` with 2D pan tracking.
* **Multimedia & Streaming**: Implemented `UidlVideoPlayer` with live stream badge indicator, overlay controls, and playback toggle.
* **Device & Media Pickers**: Implemented `UidlImagePicker` for camera and photo gallery asset selection with real-time preview and file state binding.
* **Extended Actions**: Added `upload` (multipart API upload), `confirm` (customizable modal dialogs), and `copyToClipboard` actions.
* **Quality Assurance**: 165/165 passing tests across component registry, parser, evaluation, and interactive integration suites.

## 0.1.5

* **API Action**: Full HTTP client integration with method, body, headers, and result/error state paths.
* **Query Action**: Database query execution with target, params, and result/error state paths.
* **Theme Integration**: `UidlThemeAdapter` to convert between UIDL themes and Flutter `ThemeData`.
* **State Management**: `UidlDocumentState` (ChangeNotifier) for reactive state with `getState`, `setState`, `executeAction`.
* **Accessibility**: `semanticLabel` and `tooltip` props for screen readers and tooltips.
* **Animation**: `animation` prop for `AnimatedSwitcher` transitions.
* **Icon Widget**: 150+ icon names mapped to Flutter `IconData` with `name`, `size`, `color` props.
* **Image Widget**: Support for network, asset (`asset://`), file (`file://`), and base64 (`data:image/`) images with `width`, `height`, `fit` props and error placeholder.
* **Slider Widget**: Configurable `min` and `max` props (default 0.0-1.0).
* **TextField Widget**: `obscureText`, `readOnly`, `enabled` props with improved state sync.
* **ListView Widget**: `shrinkWrap` and `scrollable` props for performance control.
* **@immutable annotations**: Models annotated for better static analysis.
* **Stricter lint rules**: 30+ additional lint rules in `analysis_options.yaml`.
* **Bug fixes**: Fixed `ThemeResolver.parseColor` crash with `Color(int)` in Dart 3.x.
* **Tests**: 134 tests passing including new API, Query, Theme, and State tests.

## 0.1.4

* First pub.dev release, version-aligned with npm `uidl-runtime` 0.1.4.
* Parse UIDL documents, evaluate expressions, resolve `$bind`, dispatch actions.
* Render the 37-type catalog to Flutter widgets (DataTable, Chart, Dialog, Kanban, TreeView, and code marks included).
* Reject document `setState` into the reserved `$data` envelope (`INVALID_STATE`).
