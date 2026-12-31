# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versioning follows
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.5.0] - 2027-01-01

Widgets and recipe pages look different at rest and on a phone. A host that compares screenshots needs new ones; no name or
type that a host uses was removed. A validator of an earlier release refuses documents that use the new members.

### Added

- Column and `Text` `format: "decimal"` for a decimal kept as a string: grouped by locale, every fraction digit as stored.
- `ListPageMeta.searchPlaceholder`.
- `compileCheckoutPreset` and `compileForumPreset` option `card: true`, which draws their forms as a form card. The default pages are unchanged.
- `DescriptionList`; `Button` `loading`, `danger` and `ghost`; `help`, `required` and `valueType` on controls;
  `DataTable` `status`, `narrowLayout`, sorting; `Sidebar` `collapsible`, `menuLabel`, `brand`; form `maxWidth`,
  `FormPageMeta.sections`, `FieldMeta.help`, `ListPageMeta.emptyMessage`; `ShellNavItem.group`, `ShellMeta.actions`,
  `ShellMeta.userArea` and `ShellMeta.collapsible`.
- Recipe options `FieldMeta.inputType`/`inputMode`/`width`, `ListPageMeta.createLabel`/`showIndex`/`statusColors`,
  `StateTransition.danger`, and a confirmation for a transition with `confirm`; `Button.confirm` and `Dialog.footer`; `DataTable` column `valueLabels`; a
  `$query` filter's `omitWhenEmpty`.
- **`command.fieldErrorsPath`.** A `command` writes the field errors of a refusal to this state path, as `mutate` does,
  and empties it when the command starts and when it succeeds. The React, Android, Flutter and Rust runtimes do the
  same. A validator of an earlier release refuses a document that names it.
- **SEO output for Site/Portal Manifest sites.** A section's `seo` block also takes `locales` (`id`, `en`), `og`
  (`image`, `type`) and `jsonLd` (`Product`, `Article`, `Organization` or `FAQPage`). `renderRouteSeo` returns the
  escaped `<head>` tags and response headers of a request, `buildSitemapXml` and `buildRobotsTxt` cover the public
  routes, and `uidl-runtime/recipes` exports them without React or zod. A private route gets `noindex` and
  `no-store` and nothing else. Validation has the new issue code `invalid_json_ld`. A validator of an earlier
  release rejects a manifest that uses the new members.
- **A component takes parameters** (ADR-0029). A definition declares `params`, an instance gives `args`, and the content
  reads `{"$bind": "param.<name>"}` in props, expressions, conditions, repeats and actions. A parameter of the type
  `action` holds what a button inside the component does. Data that is given as an argument stays data: it never becomes
  a binding, an action or the path that an action writes.
- **`variants`** say what a choice changes on the nodes of a component: props, style, arguments, the condition and the
  theme variant, for a boolean parameter or one with an `enum`.
- A document whose components are given actions of more than 1,000,000 JSON values in one pass, or nested deeper than
  512 levels, fails as a whole with the code `RENDER`. A component can hand on twice what it was given, so a small
  document could describe millions of actions. `validateUidlSemantic` reports it as
  `COMPONENT_ACTIONS_EXCEEDED`, for the state and the lists the document holds.
- `validateUidlSemantic` reports a parameter that is not declared (`UNKNOWN_PARAM`), one that is declared or read
  wrongly (`INVALID_PARAM`), an argument that is missing or of the wrong type (`INVALID_ARGUMENT`), and a variant for a
  choice or a node that does not exist (`INVALID_VARIANT`).
- The types `UIDLDefinition`, `ComponentParam`, `ComponentParamType` and `ComponentPatch`.
- The shared suite has the class `event`: it fires events of a shown document and compares the state after them. There
  are 139 shared cases now.

### Changed

- **Recipe pages have a composition.** A new part of the stylesheet, hung only from class names the recipes and `wrapInShell` write, gives a list, report, dashboard and tree a page gutter and a card surface, keeps the sidebar in view while the page scrolls (it opens at the current entry, with the user's row at its foot), sets one label column for form rows, frames settings and wizards as one card, and puts landing and catalog sections on one content column. Text inside the shell is 14px (a `.meridian-ui` host keeps its scale). A host may set `--uidl-page-gutter`, `--uidl-form-label-width`, `--uidl-shell-text-size` and `--uidl-site-width`. Hand-composed documents are not affected, except that a badge is as wide as its words.
- The `wizard` recipe lays its fields out as the `form` recipe does, so each control is named by its label.
- In a table of five columns or fewer where no column declares a `width`, status, date, number and check columns take two thirds of the share of a text column.
- A list or report whose table has less than 36rem, such as beside a sidebar on a tablet, stacks its rows as a phone does. A status wraps before it loses a word, and the labels of a form take at most 35% of a card.
- A pager with one page shows only the range, and none at all for an empty list. A stacked row leaves out empty values and keeps its open button when the table has an index column.
- `dashboardRecipe` prints a `currency` or `decimal` figure with the locale and currency of the page.
- The alert of the `form`, `wizard` and `settings` recipes shows only while there is a message. A request that ran again or succeeded left an empty alert.
- `FileUpload` gives each accepted file with its bytes (`event.accepted[].file`), and shows preview and download only where `onFileAction` is handled. Its help and error text use the styles of the other form controls, and the input names its error.
- A toast no longer blocks the controls below it. A phone shows it at the top, away from the buttons at the end of a form.
- The shell names its navigation bar in the current language. Catalog headings wrap on phones and pagination keeps both arrows inside a narrow container at double text size.
- **Widgets have one look at rest.** Controls have a visible boundary, one height and linked help and error text;
  buttons, tables, navigation and form rows share one scale. The hooks are `uidl-*` class names, and a host may set
  `--uidl-control-height`, `--uidl-control-border`, `--uidl-danger` and `--uidl-primary-bg`/`--uidl-primary-fg`.
- The `list` recipe shows no row numbers; the `form` recipe prints a checkbox's label after its box and takes a
  checkbox row out of the two columns; a `wrapInShell` sidebar collapses behind a menu button below `md`, and the top
  bar no longer repeats the title of a page that has its own heading.
- A `DataTable` of three or more columns reads as label and value lines on a phone (`narrowLayout: "table"` keeps
  the columns).

### Fixed

- Headings and values no longer stay dark under `.dark` when the host sets no text colour. An empty amount field's `placeholder: ""` is kept.
- A shell without a signed-in user shows no empty rule in its sidebar.
- `min-h-row-large` and `min-h-row-largest`, which headers and bars are given, had no rule. A shell without a signed-in
  user, actions or sign-out no longer shows an empty top bar, and its pages all stand on the theme's `surface`. The page name in its top bar is a level-1 heading.
- The `responsive` node property schema now describes what the renderer reads,
  `{ padding: { md: "p-4" } }`; the earlier shape was accepted and ignored.
- An unchosen filter of a generated list or report no longer empties it.
- A theme's primary colour (`--color-primary`) fills primary buttons.
- A `Switch` can be focused and turned, and writes its new state. A `Dialog` keeps focus and closes on Escape.
  Radio groups without a name no longer share one.
- An `api` action whose `url` is not a string is refused. It asked for the text the value turns into.
- `validateUidlSemantic` reports a child that is `null`, or anything else that is not an object, as `INVALID_NODE`. It
  threw a `TypeError` for `null`, and said of a number or a text that its id is missing.
- `validateUidlSemantic` reports a `root` or a definition that is not an object as `INVALID_NODE`, and a document without
  a `root`. It called such a document valid.
- A button whose label wraps on a narrow screen grows instead of letting the text spill out of its 2rem.
- A toast is no wider than the screen; on a phone its left edge and start of the message were cut off.

## [0.4.2] - 2026-12-24

The message of an action that failed looks like a failure. Nothing has to change in a host.

### Added

- `tone="error"` on `Snackbar`, for a host that shows one itself.

### Fixed

- The snackbar of an action that failed looks like a failure: an exclamation mark in red, where it had the green check of
  a confirmation. A screen reader says it at once, because it is an `alert` now. A test that looks for this message by
  the role `status` needs `alert`. The snackbar of a `showSnackbar` action is as before.

## [0.4.1] - 2026-12-24

The pages that the compilers write, and four example documents, fit a phone. Nothing has to change in a
host. Of the four documents, the npm package has `saas-growth-suite`, in its gallery.

### Changed

- The headline figures that `compileDashboardPage`, `compileListPage` and `compileReportPage` write
  stand side by side as far as there is room for 180 pixels each. They were in one row however many
  there were, so four of them had under 100 pixels each on a 390 pixel phone and a long figure ran
  into the next one. They still take one row where they fit in it.
- The `dashboard-analytics`, `finance-ops-suite`, `knowledge-pack-suite` and `saas-growth-suite`
  documents fit as many cards, charts and tables side by side as have room, and the side menu of the
  first two lies across the top below 768 pixels. At 1024 pixels and wider they lay out as before.

## [0.4.0] - 2026-12-24

A host may have to change for two things. An action whose state path starts with `state.` now writes
where the bindings of the document read, so a document that read such a value from `state.state.` has to
read it from `state.`. And a document that renders more than 100,000 nodes is refused, unless the host
sets a higher `maxRenderedNodeCount`. The Android, Flutter and Rust runtimes named below are in this
repository and not in the npm package.

### Added

- `runtime-rust`, a runtime for Rust programs. It resolves a document to a tree of widgets and runs
  its actions, for any user interface toolkit and any async runtime or none, and passes the shared
  conformance cases (ADR-0025). It is not on crates.io yet.
- `maxRenderedNodeCount`, for `UIDocumentRenderer`, `renderUIDocument` and `validateUidlSemantic`: how
  many nodes a document may render, with its definitions expanded and its repeated nodes counted once
  per item. The default is 100,000, as in `runtime-rust`. A document over it is not rendered: the
  fallback takes its place, `onError` is told with the code `RENDER`, and `renderUIDocument` throws. The
  validator reports `NODE_COUNT_EXCEEDED`. A host that renders more sets a higher one (ADR-0026).
- `spec/semantics/rendering.md`, which says which nodes a document shows: visibility, definitions,
  repeats, slots, ids, props and limits. Thirteen shared cases list the nodes, and every runtime runs
  them (ADR-0027).
- Shared cases for every operator and aggregate of the expression grammar, for the values that read as
  a number, and for binding paths. There are 129 shared cases now.

### Changed

- A state path of an action may start with its scope, as a binding does: `state.form.status` and
  `form.status` are one place, for `setState.path`, `statusPath`, `errorPath`, `fieldErrorsPath`,
  `resultPath` and `api.dataSource`. The React, Rust and Android runtimes wrote the first below a key
  named `state`, where no binding of the document read it (ADR-0028).

### Fixed

- `runtime-android` and `runtime-flutter` show the nodes the React and Rust runtimes show. Android showed
  hidden nodes, drew a repeated node once and knew no definitions or slots. Flutter had no definitions or
  slots and read neither `state` nor `repeat.itemName`. Both gave a table no rows of its `dataSource`, and
  took an empty list for false in a condition (ADR-0027). `runtime-flutter/CHANGELOG.md` has the details
  for Flutter hosts.
- `runtime-android` and `runtime-flutter` evaluate expressions as the React and Rust runtimes do. Neither
  had the aggregates `sum`, `avg` and `count`, told a missing value from `null`, or read `true`, `null` or
  empty text as a number. Android allowed a nesting of 32 instead of 64 and gave `false` for a comparison
  without a number, where the specification says `null`. A `setState` that writes an object wrote `null`.
- `runtime-android` runs every action of the specification. `mutate`, `command`, `download`, `query` and
  `api` reach the host through one handler, `onRequest`, which may answer later. `statusPath`,
  `errorPath`, `fieldErrorsPath`, `resultPath`, `onSuccess` and `onError` work, `showDialog` and
  `validate` have handlers, and a request without a handler is refused. `mutate` and `command` read keys
  the schema does not have, `query`, `api`, `showDialog` and `validate` did nothing, and a
  `UidlDocumentSession` gave its host no way to set a handler: it does now, as `session.actions`.
  `session.loadSources()` asks for the rows of the `$query` sources.
- A `setState` into an item of a list (`rows.1.done`) keeps the list on `runtime-android` and
  `runtime-flutter`. Both replaced the whole list with an object that held only the new value. A key that
  is no place in the list is refused with `INVALID_STATE`, as in `runtime-rust`.
- An action on `runtime-android` changes only the state of its session. A `setState` to a nested path
  changed the document itself, so the next session of the same document started with the value.
- `runtime-android` and `runtime-flutter` leave a key out of a `payload` when its binding leads to nothing,
  as the React and Rust runtimes do. They sent `null`, which a host can take for a value to write.
- An arithmetic operator or an aggregate whose result is too large for a number gives `null`, as a
  division by zero does. It gave `Infinity`, which JSON cannot hold.
- What a document renders has a limit. `maxNodeCount` counts the nodes a document holds, and a document
  of 2 KB whose definitions hold one another, or whose repeated nodes are inside one another, could
  render millions of them.
- An instance inside another instance of the same definition is rendered. A card in a card was left out,
  and reported as a circle of definitions. A definition that holds itself still is (ADR-0026).
- A row of a repeated node is passed on as it is. A row that held `$bind` or `$expr` was resolved, though
  it is data and not part of the document.
- A `componentId` such as `constructor` is reported as unknown. It found a member that every JavaScript
  object has.
- `validateUidlSemantic` and `validateAndSanitizeUidl` refuse a document that is nested deeper than
  the call stack holds, with `TREE_DEPTH_EXCEEDED`. They threw a `RangeError`. `uidl-validate` names
  such a file and checks the next one.
- `validateUidlSemantic` reports `NODE_COUNT_EXCEEDED` once, at the first node over the limit. It
  reported it for each node after it, 19,500 times for a document of 20,000 nodes. The message names
  the option that sets the limit.
- `Chart`, `MeridianBarChart` and `MeridianLineChart` draw a series of more than about 120,000 points.
  They threw a `RangeError`.

## [0.3.0] - 2026-12-23

### Added

- `HttpAdapter` takes a function for `headers`, sync or async, and calls it before each request,
  so a host can send a token it has just refreshed. The wait for it counts in `timeoutMs`. When it
  throws, nothing is sent and the call rejects with the `DataError` it threw, or with `network`.
  Equal reads that share one request share its headers, so a host whose user changes makes another
  adapter.

### Changed

- **Public type change:** `DataErrorCode` has two more members, `"unauthorized"` and
  `"rate_limited"`. A `switch` without a default or a `Record<DataErrorCode, ...>` that lists every
  code does not compile until it has them.
- **Public type change:** `HttpAdapterOptions["headers"]` is `HeadersInit` or a function that
  returns it, or a promise of it. Code that passes headers needs no change; code that reads them
  back from the options has to tell the two apart.
- `HttpAdapter` tells apart statuses it all reported as `validation`: 401 is `unauthorized`, 429 is
  `rate_limited`, and 412 is `conflict`, the code `InMemoryAdapter` and 409 already have for a stale
  version. 422 and every other 4xx without a code of its own stay `validation`. A document or a host
  that tested `error.code` for `validation` to catch a 401, 412 or 429 has to test for the new code.
- `UIDocumentRenderer` no longer subscribes again (`DataAdapter.subscribe`) for every new `session`
  object, only for one that changes a query. A host whose feed depends on who is signed in passes
  another `dataAdapter` when that changes.
- The error of a realtime subscription is written to `state.$data.<name>.error` as
  `{code, message}`, the shape `queries.md` gives it and a failed fetch writes. It was the message
  alone, so a document that shows it binds `state.$data.<name>.error.message`.

### Fixed

- `HttpAdapter` sends headers given as a `Headers` object or as a list of pairs. It dropped them
  without a word, `Authorization` included. A host header also replaces the adapter's own `Accept`
  or `Content-Type` when its name is written in another case, instead of being joined to it.
- Aborting the `AbortSignal` passed to a call of `HttpAdapter` cancels its network request. Until
  now the call rejected and the request ran on. Equal reads share one request, which is cancelled
  when the last of its callers aborts. A call whose signal is aborted already sends nothing.
- `UIDocumentRenderer` subscribes with the resolved query of a source, as it fetches. The adapter
  got the `{"$bind": "state.x"}` as it stands in the document, and no new subscription when that
  state changed. Only the source whose query changed is subscribed to again, and what a replaced
  subscription still delivers is dropped.
- A realtime message is one write of the state store. It was three, and a listener could read the
  rows of one message with the total of another. A message also clears the error before it.
- A `$query` that fails, by its fetch or its subscription, keeps the code of any `Error` whose
  `code` is a `DataErrorCode`. Only the runtime's own `DataError` class kept it, so a 403 from an
  adapter with an error class of its own reached the document as `server`, with the name of the
  class in front of the message. An error with another code, such as `ECONNREFUSED`, is still
  `server`, and `isDataError` still tells the runtime's own class alone.
- What `DataAdapter.subscribe` throws is written as the error of its source. It was swallowed. A
  fetch of that source that succeeds afterwards clears it.
- Patched the transitive audit finding of the development toolchain: `semver` 6.3.1, 7.7.4 and
  7.8.5 (GHSA-rfgr-cjwv-66j6), through `eslint-plugin-react-hooks`, `vite-plugin-dts` and
  `typescript-eslint`. The overrides now resolve `semver` 6.3.2 and 7.8.6, and `pnpm audit`
  reports nothing. The published package does not use it.

## [0.2.1] - 2026-12-06

### Fixed

- A document rendered with a dark theme puts the `dark` class on its root's element, beside the
  theme's CSS variables. The widgets' `dark:` classes apply under that class, so a table, for
  one, stayed light under a dark theme unless the host put `dark` on an ancestor itself.
  `UIDocumentRenderer` and `renderUIDocument` both do it. The menu of a `DataTable` row, which
  renders outside the root in a portal, still follows only an ancestor's class.
- A border that names no colour takes the border token (`--color-border`): the theme's on a
  themed document, the stylesheet's own otherwise, and the dark one under `.dark`. Tailwind 4
  draws such a border in the text colour, and the rule that was meant to soften it set a
  variable Tailwind 4 does not read. A colour class or an inline colour still wins.
- The Meridian light theme's `text-secondary` is gray-700 (`#525252`, 7.81:1 on white). It was
  gray-600 (`#7C7C7C`), 4.17:1 on white and 3.76:1 on its `surface-container-high`, below the
  4.5:1 WCAG AA asks of text that size. A test now holds `text-primary` and `text-secondary` of
  every shipped theme to 4.5:1 on its canvas and every surface.
- A form that `buildFormPage` builds no longer gives a `Checkbox` or a `Switch` the `size` prop,
  which neither takes. A test now holds the screens the reference application builds, and the
  documents of its gallery, to the props their widgets declare; the gallery's `Slider` lost a
  `readOnly` it did not take, and its active sidebar row the border classes the shipped
  stylesheet does not have.
- The `website-landing` document's hero and feature cards fit as many columns as have room. They
  were two and three columns at every width, under 150 pixels each on a 390 pixel phone, and
  now stack there. At 1280 pixels they lay out as before.

## [0.2.0] - 2026-12-06

### Added

- Add `ActionInterpreter.updateContext`, which replaces the host's side of an interpreter's
  context (session, route, data, handlers, data sources and `api` limits) and keeps its event
  bus, its state store and its count of `api` calls in flight. Export the `ActionContext` and
  `ActionHostContext` types.
- Add `withValueAt(state, path, value)`, which returns the state with the value written and
  leaves the given state as it was. The document state store writes with it.
- `validateUidlSemantic`, and with it `validateAndSanitizeUidl`, reports an expression the
  grammar does not define, under the new issue code `MALFORMED_EXPRESSION`: an operator the
  grammar does not have, operands that are not a list of the right length, a canonical `op`
  without one of its operands, an aggregate without a known reducer, a collection or a field,
  and nesting deeper than 64 levels. It reads the visibility condition of a node, every
  `$expr`, the condition of an `if` action wherever the action is nested, and the
  `visibleWhen` of a `DataTable` row action. A `path`, or the `over` of an aggregate, that
  names no render scope is reported as `INVALID_BINDING_SCOPE`. The evaluator resolves such
  an expression to `undefined`, so its condition was never met and nothing said why. A
  document that holds one no longer passes validation.
- `validateUidlSemantic` reports a state path an action may not write, under the new issue
  code `INVALID_STATE_PATH`: `setState.path`, the `statusPath`, `errorPath`,
  `fieldErrorsPath` and `resultPath` of `mutate`, `command` and `download`, and
  `api.dataSource`, wherever the action is nested. It reports what `ActionInterpreter`
  refuses with `INVALID_STATE` when the action runs, in the same words: a path into `$data`,
  a path through `__proto__`, `constructor` or `prototype`, and a `setState.path` that is
  empty or not a string. A document that names one no longer passes validation.
- `validateUidlSemantic` reports `__proto__`, `constructor` and `prototype` as a segment of a
  binding path (a `$bind`, the `path` of an expression, the `over` of an aggregate) and in
  the name of a data source, under the new issue code `RESERVED_PATH_SEGMENT`. No path
  resolves such a segment: the binding reads `undefined` whatever the model holds, and the
  data source is not fetched. Until now nothing said so.
- `validateUidlSemantic` reports a prop the renderer does not pass on to the widget, under the
  new issue code `HELD_BACK_PROP` (ADR-0014): `dangerouslySetInnerHTML`, `ref`, `key` and
  `__proto__` on any node, and on the runtime's own widgets a prop whose name starts with
  `on`, the attributes that make an element act on the host page, and `action` on a `Form`.
  Until now only a development build said so, in the console, while it rendered. A document
  that names one no longer passes validation. The validator knows a widget by the type of the
  node: a host that has registered its own widget for a built-in type names that type in the
  new option `hostWidgetTypes`, and the widget's props are then held to the rule for a host's
  widget.
- `UIDocumentRenderer` keeps a document that fails while it renders from the page around it
  (ADR-0017). An error boundary around the document stops what a widget, a custom component
  or the version guard throws. A fallback with `role="alert"` takes the place of the document,
  and the new `onError` prop is told with a `DocumentErrorReport`: a `code` of the error
  taxonomy (`RUNTIME` unless the error carries one), a `message`, the `source`, `fatal: true`
  and the thrown value as `cause`. The new `errorFallback` prop replaces the fallback with a node, or with a
  function of the report and of `retry`. The text of the fallback is the new runtime message
  `documentError`, in `en` and `id`. Until now such an error went up through the tree of the
  host, and React unmounted the page: a `Button` whose label is bound to an object was
  enough.
- `UIDocumentRenderer` tells `onError` about a node it cannot render while the rest of the
  document is shown (ADR-0017). The report says `fatal: false` and carries the `nodeId`. Its
  code is `UNSUPPORTED_COMPONENT` for a type the registry does not hold, for a `componentId`
  without a definition and for a custom component the host has not registered, and
  `DOCUMENT_VALIDATION` for definitions that refer to each other in a circle. The host is
  told after the commit, once per node for as long as it passes a document with the same
  `id`. Until now only a development build named such a node, in the console, and a
  production build left it out without a word.
- `ActionInterpreter.execute` reports an action that fails on the event bus, as `action-error`
  with the `ActionReport` of the failure, and `UIDocumentRenderer` tells `onError` (ADR-0017).
  The report says `source: "action"` and `fatal: false`, and carries the `action` the event
  ran. Its code is the one of the failure when the error taxonomy holds it (`UNKNOWN_ACTION`,
  `INVALID_STATE`), and `RUNTIME` otherwise. Every failure is told. Until now only a
  development build said so, in the console. What the host's handler rejects in a `mutate`,
  `command`, `download`, `query` or `api` is answered as before and is not told to `onError`.

### Changed

- `Row` lays out as a flex row and `Column` as a flex column by default (ADR-0023), as the
  Flutter runtime lays them out. They rendered a plain `<div>`, so a `Row` that named no display
  stacked its children, and a `gap` without one spaced nothing. A display or direction the
  document gives still wins (`grid`, `hidden`, `flex-col`). A document that relied on a `Row`
  stacking its children gives it `flex-col`. A `Column` stretches an inline child, such as a
  button, across its width unless the document aligns it.
  - No box of the JSON documents the package ships moves. In the reference app the gaps of the
    `Column` nodes under 121 ids now apply, and the print formats lay out their rows as written.
  - `Spacer` takes the free space with `flex-auto` in place of `flex-1`, so it keeps a height or
    width the document gives it, which `flex-1` ignores in a flex Row or Column: the signature
    spaces of the print formats keep their height.
  - On a narrow screen the print formats wrap the 47 rows that spread their children to both
    ends, and the settings tabs wrap. The buttons of the dashboard's invoice cards keep their
    width.
- The package is built for the browsers of Baseline Widely Available on 2026-01-01: Chrome and
  Edge 111, Firefox 114, Safari and iOS 16.4 (ADR-0022). 0.1.18 was built for Chrome 87, Edge
  88, Firefox 78 and Safari 14, yet the stylesheet, which Tailwind CSS 4 builds, keeps 95.5%
  of its bytes in cascade layers, which none of those browsers has. The package supports
  Chrome and Edge 111, Firefox 128, the Firefox Tailwind CSS 4 names, and Safari 16.4, or
  later. An app that supports an older browser must transpile the package itself.
  - The build no longer lowers class fields, logical assignment and optional chaining: 20 of
    the 105 JavaScript files no longer parse as ES2020. The four helper modules under
    `dist/_virtual/` that lowered class fields are gone.
  - From the same sources, the ES build is 519,186 bytes in place of 529,895, and the CommonJS
    build 388,930 in place of 395,469. Bundled with Vite, an app that imports only the state
    store takes 2.0 kB in place of 2.7 kB, and one that renders documents 186.9 kB in place of
    189.1 kB. The declarations and the stylesheet do not change.
- The package is built with Vite 8, which bundles with Rolldown and transforms and minifies with
  Oxc, where Vite 6 used Rollup and esbuild; `vite-plugin-dts` 5 writes the declarations. What
  the package exports and its declarations stay as they were:
  - Built from the same sources for the browsers of 0.1.18, the ES build is 14% smaller,
    529,895 bytes in place of 618,597: it keeps fewer comments, and its code is 8% shorter.
    The change of browsers above takes it to 519,186. `actions/`, `editor/` and
    `presentation/` each gain the `index.mjs` that re-exports their modules.
  - In the CommonJS build, the code the two entries share moves from `recipes.js`, which
    `uidl-runtime.js` required, into a chunk of its own that both require.
  - The declarations differ only in the quotes of `import('react')`. The entry files
    `uidl-runtime.mjs`, `recipes.mjs` and `recipes.js` hold only imports and exports, and come
    without a source map.
- The development toolchain moves to the next major release of each tool. None of these
  changes the published package.
  - Tests: jsdom 31.0.1, which parses CSS and matches selectors with an engine of its own
    instead of `css-tree`, `@asamuzakjp/dom-selector` and `@asamuzakjp/css-color`. It
    substitutes `var()` in computed values, as a browser does, where jsdom 30 returned the
    reference as written; the three tests that read a `var()` from the computed style now read
    the inline declaration.
  - Tests: Vitest 5.1.2, with `@testing-library/jest-dom` 8.0.0, the release of jest-dom for
    Vitest 5. Vitest 5 clears the calls every mock has recorded before each test, fails a test
    that does not await an asynchronous assertion, and throws for a `vi.mock` call outside a
    module's top level. The suite passes unchanged.
  - Apps and tests: Vite 8.4.1 and `@vitejs/plugin-react` 6.3.1. The reference and
    workspace-control apps build with them, and Vitest transforms the tests with them.
  - The bundle budget check bundles each case three ways: with Vite 8, so with Rolldown; with
    Rollup 4, which Vite 7 and before bundle with; and with esbuild 0.28.2. The repository names
    esbuild, Rollup and `@rollup/plugin-node-resolve` as dev dependencies of their own: Vite 8
    takes esbuild only as an optional peer and does not bundle with Rollup.
  - The Vite and Vitest configurations move to `vite.config.mts` and `vitest.config.mts`. Every
    build and every test run warned that its configuration could not load under
    `configLoader: 'native'`, which Vite plans to make its default: the root package is not
    `"type": "module"`, so Node reads a `.ts` file of it as CommonJS. An `.mts` file is an ES
    module either way, and the Vite configuration no longer reads `__dirname`, which an ES module
    does not have.
  - CI: the workflow pins `actions/setup-java`, `subosito/flutter-action` and
    `actions/upload-artifact` to a commit, as it pinned its other actions already. Each is the
    commit its tag, `v4`, `v2` and `v4`, names today, of releases v4.9.1, v2.23.0 and v4.6.2,
    so CI runs what it ran; a tag that moves no longer changes that.
  - Types: TypeScript 7.0.2, the native compiler, checks the code: `tsc`, so `pnpm typecheck`
    and the build's `tsc -b`. It checks the same 1,194 files as TypeScript 6 in about a sixth of
    the time: 8.4 s in place of 49 s, the medians of three rounds on a shared machine. The one
    file more than before is the declaration file of `@typescript/typescript6`, which re-exports
    TypeScript 6's. TypeScript 7.0 has no stable JavaScript API, so the declarations are still
    written through TypeScript 6's: as the TypeScript 7.0 release recommends, the dev dependency
    `typescript` is `@typescript/typescript6`, which installs TypeScript 6.0.3, and
    `@typescript/native` is TypeScript 7. `vite-plugin-dts`, typescript-eslint, the style
    safelist test and the mock server import the TypeScript 6 API, and `tsc6` runs TypeScript 6.
    Neither move, from TypeScript 5.6 to 6 nor from 6 to 7, changes a byte of the build.
    `tsconfig.json` drops `baseUrl`, which TypeScript 6 deprecates and 7 removes; every `paths`
    entry is relative already. It names `"types": ["node"]`, since neither includes every
    package under `node_modules/@types` by default. pnpm warns that
    `@typescript-eslint/typescript-estree` 8.74.0 wants TypeScript 7.1 as `@typescript/native`:
    that is for its experimental tsgo backend, which the lint configuration does not turn on.
- A host with an error boundary of its own around `UIDocumentRenderer` no longer receives
  what the document throws while it renders. It sees the fallback of the runtime instead, and
  hands the error on to its boundary by throwing `report.cause` from `errorFallback`.
  `renderUIDocument` still throws to its caller.
- An `INVALID_BINDING_SCOPE` or `MALFORMED_BINDING` issue names the node it was found in
  (`nodeId`), as the other semantic issues do.
- A change of `session` fetches again only the `$query` data sources whose query reads it
  (ADR-0018). Every source used to be fetched again for every new `session` object. A host
  whose data depends on the session in a way no query shows, such as the headers of its
  adapter, passes another adapter or a new `dataRefreshToken` when the session changes.
- `smoke:package` mounts a document from the packed tarball under the oldest and the newest
  React release of each major in the peer range, through the ESM and CommonJS entries, in
  development and production builds. It used to bundle a consumer without rendering it.
- Without the capabilities of the host, `parseListQueryParams` sorts a list only by one of its
  columns or by its default sort field. A link that sorts by another field opens the list in
  its default order; a host that allows more names them in the `sortableFields` of the
  collection and passes `{ hostCapabilities }`.
- `binding.schema.json` rejects `__proto__`, `constructor` and `prototype` as a segment of a
  path (ADR-0013), as `validateUidlSemantic` does with `RESERVED_PATH_SEGMENT`. It admitted
  them, so a consumer that checked a binding or an expression with the schemas alone accepted
  `state.__proto__.x`. Only the whole segment is reserved: `state.constructorName` stays
  valid.
- `formatCellValue`, and with it every money and date cell of `DataTable` and a `Text` with a
  `format`, keeps the `Intl` formatter it builds, one per locale and currency (per locale for
  dates), at most 32 of each kind. It built a new one for every cell: a page of 500 rows with
  a money and a date column built 1,000 formatters on every render. Formatting the cells of
  such a table is about 48 times as fast, and rendering it to a string about 3 times. A kept
  formatter stays in the time zone it was built in.
- The renderer builds the engine of a theme once per theme object and keeps it. It built one
  for every node on every render, each listing every token of the theme. A state write in a
  form of 100 fields with the default light theme renders about 2.5 times as fast. A theme is
  read once: a host changes it by passing another theme object, not by changing the one it
  passed. `createThemeEngine` still builds a new engine on every call.
- `UIDocumentRenderer` renders a node again only when what it shows changes (ADR-0019). It
  rendered every node of the document on every state write. Each node is now a component of
  its own that works out its view when the state changes and renders when a prop it shows is
  another value, it is shown or hidden, or its `repeat` has another list; a node without a
  binding, an expression, a condition or a data source does not listen at all. A keystroke in
  a compiled form of 100 fields renders about 17 times as fast, in one of 300 fields about 23
  times, and a write that no node reads about 40 times (jsdom, medians of five alternating
  process pairs on a shared machine). Identity is the contract: a node, a definition,
  `session`, `dataSources`, `registry`, `customComponents` or `messages` changed in place is
  not rendered again, and a host that passes new ones on every render renders every node as
  before. A widget registered after the document mounted is not used by the nodes already
  rendered until they render again for another reason, such as another `registry` object: a
  host registers its widgets before it mounts a document. A custom component still renders on
  every write. `renderUIDocument` is unchanged.
- A row of `DataTable` renders again only when its row object, its position, or what every row
  reads (the columns, the actions, the locale, the currency, the messages, the handlers)
  changes. A write that changes one row rendered every row of the table, formatting every cell
  again; it now renders that row. Such a write in a table of 500 rows is about 11 times as
  fast in jsdom and about 4.6 times in headless Chrome, where layout takes part of the time
  (medians of five alternating pairs), and a mount takes as long as before.
- A `DataTable` that shows more than 100 rows renders only the rows near the screen, and a
  spacer row above and below them for the rest (ADR-0020). It rendered every row it showed: a
  page of 500 rows, the page size "All", `paginate: false`, or a compiled list that asks for
  every row. A table of 5,000 rows now mounts in about 5 ms instead of about 375 ms and keeps
  30 rows in the DOM. A write that changes one of its rows takes under 1 ms instead of 13 to
  18 ms. Scrolling through it holds 60 frames a second with the right rows in every frame
  (headless Chrome, five alternating rounds). The window follows a scroll of the table's region
  or of the page, a resize, and a change of size. Every row still renders in a table with a
  wrapping column, a table of 100 rows or fewer, a table rendered to HTML on the server, and a
  printed page. The scroll height and the printout are as before. A windowed table sets
  `aria-rowcount` and `aria-rowindex`. Find in page finds only the rows rendered, and focus in
  a row scrolled far away is lost; a document that needs every row on the page sets
  `windowing: false` on the table. In jsdom, which lays nothing out, a long table holds its
  first 40 rows, so a host test that looks for a row further down pages the table or gives it
  a layout.
- The ES build is one file per module, and `package.json` declares that no module does
  anything on import (`"sideEffects": ["**/*.css"]`, ADR-0021). An app's bundler now keeps
  only the modules the app uses. In one file, every module's top-level code ran on import and
  kept the whole runtime. An app that used only `createDocumentState` bundled 277 kB with Vite
  (290 kB with esbuild) and now bundles 2.2 kB. Other cases shrank as well:
  - theme tokens, from 276 kB to 7 kB
  - a recipe from the root entry, from 288 kB to 13 kB, now without React
  - the document schema, from 275 kB to 95 kB
  - the renderer, from 305 kB to 192 kB, now without zod

  `scripts/check-bundle-budget.mjs` holds each case to a budget, and the package smoke runs it
  against the packed package. Node, when it loads the ES entry without a bundler, reads 99
  files of the package instead of one: about 14 ms more, once per process, on a laptop. The
  CommonJS build stays one file per entry.
- zod comes from the app: the build leaves it to the app's bundler, as it leaves React
  (ADR-0021). npm already installed zod for every app, but the package carried a copy of its
  own, so an app that uses zod itself bundled two. The runtime imports zod as a namespace,
  because esbuild keeps all of zod for `import { z } from "zod"`. With the named import, an app
  that used `DocumentSchema` bundled 448 kB instead of 97 kB. A lint rule refuses the named
  import in the runtime's source. Without a bundler, Node loads all of zod from the app's
  `node_modules` with the root entry, unless the app has loaded it already. On a laptop that
  adds about 13 ms for the ES entry and 18 ms for the CommonJS one, once per process.
  `uidl-runtime/recipes` does not load zod.
- The development toolchain is on the latest release of each major version. Of the published
  package, only `dist/style.css` changes, as listed under CSS.
  - Lint: ESLint 10.16.0, typescript-eslint 8.74.0, `globals` 17.15.0 and
    `eslint-plugin-react-refresh` 0.5.8. Lint reports what it reported before.
  - Tests: React 19.3.1, `@types/react` 19.3.3, `@types/react-dom` 19.3.0,
    `@testing-library/react` 16.3.3 and `@testing-library/user-event` 14.6.14. The peer range
    is still React 18 and 19.
  - Scripts: `tsx` 4.23.15 and `@types/node` 26.6.11.
  - CSS: Tailwind 4.3.5 (`tailwindcss`, `@tailwindcss/cli` and `@tailwindcss/vite`), with
    lightningcss 1.33.0. In `dist/style.css`:
    - Tailwind's fallback for browsers without `@property` no longer applies in the Safari
      versions that dropped `margin-trim: inline`. Its `@supports` test now checks
      `margin-trim: block` (tailwindlabs/tailwindcss#20569).
    - An empty `var()` fallback keeps a space, as in `var(--tw-backdrop-blur, )`
      (tailwindlabs/tailwindcss#20373).
    - `rounded-full` is `2147483647px` instead of `3.40282e38px`. A radius is scaled down to
      fit its box, so the corners are the same.
- CI runs the package smoke on every pull request and every push to `main`, on the oldest
  release of each Node line that `engines` admits: 22.23.4, 24.22.1 and 26.12.1. The packed
  package must bundle each use case within its budget, load `uidl-runtime/recipes` with nothing
  else installed, and mount a document on the oldest and the newest release of React 18 and of
  React 19. Only the release workflow ran it before, on Node 24 alone, so a package that failed
  it was caught only when a release was staged.
- The catalog build refuses a document that the strict semantic validator reports, such as a
  node type the default registry does not hold. It checked the document schema alone, which
  accepts any type, so four of the nine gallery entries shipped with nodes the renderer leaves
  out.
- A release of this package is tagged `uidl-runtime-v<version>`, from `uidl-runtime-v0.2.0`
  on. The Flutter package of this repository tags its releases `v<version>` and already has
  `v0.2.0` and `v0.3.0`; the releases of this package up to 0.1.18 keep their `v<version>`
  tags. The npm staging workflow runs only for a release tagged `uidl-runtime-v<version>`, so
  a release of the Flutter package skips it.

### Fixed

- A renderer given no theme applies a node's `style` classes as it does with one. It read only
  the plain strings of the layout fields, so `color`, `fontSize`, `fontWeight`, the border
  fields, `borderRadius`, `shadow`, `opacity`, `zIndex` and every responsive value, such as
  `{ "base": "column", "md": "row" }`, were silently left out. A page rendered without a theme
  now shows these styles. A token reference still needs the theme that names it, and a
  `background` one no longer becomes an unusable `bg-[{...}]` class. A border colour is the
  exception: without a theme it falls back to the stylesheet's `--color-border`.
- `wrapInShell` lays its sidebar beside the page from the `md` breakpoint up, and across the
  top of the page below it. In 0.1.13 and 0.1.18 the sidebar lay above the page at every
  width, as the shell's root `Row` named no display. An app that overrides the shell's layout
  in its own CSS can drop the override.
- `uidl-runtime/style.css` has `ps-4`, the start padding that `compileFormPage` and
  `compileSettingsPage` give their field labels. A host that copied the stylesheet showed
  those labels without it.
- The certificate of analysis print format of the Meridian reference app shows its ISO 13485
  and CE Mark badge, which was empty: it gave `Text` a `text` prop, and `Text` reads `value`.
- The loading line of the reference app's queried lists takes the secondary text colour: its
  token was misspelled.
- The 14 print formats of the Meridian reference app render the style they declare. The
  renderer left out 109 of their declarations: `textAlign` and `textColor`, which `style` has
  no field for, `flex-end` for `end`, and hex colours, which are no classes of the stylesheet.
  Ten arbitrary font sizes showed only because the reference app's stylesheet has more classes
  than `uidl-runtime/style.css`; they are inline styles now. Letterheads, right-hand columns
  and signatures are now aligned, and status lines are coloured, in colours that meet WCAG AA
  contrast as text in the light and the dark theme.
  - Backgrounds, borders and ink are theme tokens, and each page names its text colour with
    its background. Coloured text is mixed toward that text colour; blue and amber are written
    out, because the theme's accent and warning colours are too pale for that.
  - A page now takes the theme's background, which is white in the Meridian light theme and
    grey in the default light theme. Under a dark theme the pages are dark: give them the
    stylesheet's `dark` class on an ancestor as well, or their tables keep the light theme's
    text on the dark page.
- The Meridian workspace and the website landing documents, and the pattern catalog, apply
  their alignment: they wrote class names (`items-center`) and CSS values (`flex-end`) where
  `style` takes `center` and `end`, and the catalog's POS layout its grid columns, which
  `style` has no field for.
- CI runs each Maven wrapper before the Java tests, again with a fresh jar when it fails, and
  shows what the wrapper's download did. A jar that arrives empty or cut short stays where it
  is, and every later run of the wrapper fails with `Could not find or load main class
  org.apache.maven.wrapper.MavenWrapperMain`, as several CI runs did on 2026-12-05.
- The delivery note of the Meridian reference app sets its two address blocks and its three
  signatures side by side where they fit, A4 paper included, and stacks them on a phone. It
  named the grid columns in `style`, which has no field for them, so both grids stacked.
- The SaaS metrics dashboard of the catalog shows the conversion and churn rates its state
  holds, 4.8% and 0.8%, where its cards said 4.82% and 0.84%, and its audit list names a
  made-up organisation instead of a real one.
- 59 `Row` and `Column` nodes, in 23 of the 33 documents the package ships, set a gap and no
  display. The renderer drew both as a plain element, so they laid out as a block: the gap
  spaced nothing, and the three Rows stacked their children one under another. Each now sets
  `"display": "flex"` and the `flexDirection` of its type, as the slide deck's Columns did
  already, and `shippedDocuments.test.tsx` holds every shipped document to it. A flex column
  stretches its children, so the six Buttons placed directly in those Columns set
  `alignSelf: flex-start` in their `props.style` and keep the width of their label.
- Render under React 18 again. The published bundle carried its own copy of React 19's
  `react/jsx-runtime`, so 0.1.18 threw on the first render under React 18 (`Cannot read
  properties of undefined (reading 'recentlyCreatedOwnerStacks')`). `react`, `react-dom` and
  their subpaths are now left to the consumer.
- Keep one event bus and one action interpreter for as long as `UIDocumentRenderer` is
  mounted. Both were made again on every state change, so an action that was still waiting for
  the host reported to listeners that had already been removed. The `onSuccess` snackbar or
  dialog of a `mutate`, `command`, `download` or `query` did not appear when the action wrote a
  `statusPath` or any other state changed in the meantime, and neither did the message of a
  failure. `apiMaxConcurrentCalls` counted from zero again after every state change.
- Render a state write that lands while the document is mounting. The renderer subscribed to
  its state store in a mount effect, which runs after the mount effects of the widgets inside
  it, so a write or a snackbar from a host component's mount effect was lost, and so was a
  click that came before that effect ran.
- Stop calling `onRouteChange` for an action that settles after the document was unmounted.
  Its state writes still land in the store.
- Give a document its own state when the host passes no `stateStore`. Without one, `setState`
  did nothing, a `$query` data source was never fetched and a field bound to `state` could not
  be typed into, although the README mounts a document exactly that way. `UIDocumentRenderer`
  now works on a store of its own that starts from `document.state`. It keeps that store while
  the host passes the same document, as the same object or as an equal copy, and starts a new
  one for another `id` or other initial `state`. A host that passes a `stateStore` still owns
  the state.
- Stop the document state store from changing nested objects in place. A write to
  `form.customer` changed the `form` object of the state the store was created with, so
  `resetState()` did not restore nested values, two stores made from one document's `state`
  shared them, and a state that had been read earlier changed under its reader. A write now
  replaces the objects and lists along its path and keeps every other value the object it was.
- Resolve an expression the evaluator cannot read to `undefined` instead of throwing. A
  condition such as `{ "==": 5 }`, whose operands are not a list, threw `number 5 is not
  iterable`. In a `visibility` condition or an `$expr` prop that took the whole screen down,
  and in an `if` action it stopped the action. Such a node now counts as a missing value, as
  `expressions.md` says for unrecognised input, and a condition that cannot be read is not
  met. An aggregate that names a reducer other than `sum`, `count` and `avg` resolves to
  `undefined` as well; it used to be computed as an average. The conformance suite gains the
  case `condition-operands-not-a-list`.
- Show a workflow transition in every state it can start from. `compileFormPage` and the Java
  `FormCompiler` wrote the condition of a transition with more than two `from` states as one
  `or` over all of them. `or` takes two operands and every runtime reads only those two, so the
  button was missing in the third and every later state: a deal could not be marked lost from
  the proposal or the negotiation stage. The condition now nests, `(a or b) or c`.
- Make the wizard recipe walk through its steps. `compileWizardPage` and the Java
  `WizardCompiler` wrote the condition of the Next button with a `<` the grammar does not
  have, so the button was never shown, and wrote the step to go to as the path
  `state.currentStep + 1` or `- 1`, which resolves to `undefined`: Back emptied the page. A
  wizard of more than one step could not be finished. Next and Back now use the canonical
  `lt`, `add` and `subtract`. Back is disabled on the first step and stays there, and the
  stepper marks the step that is shown instead of always the first.
- Check component types against the default registry when `validateUidlSemantic` runs with
  `strictComponents`. The validator kept a list of its own, which had drifted from the
  registry: it reported sixteen registered types as unknown (`Form`, `Chart`, `ListView`,
  `GridView`, `PageBar`, `KanbanBoard`, `TreeView`, `Sidebar`, `Navbar`, `Toolbar`, `Panel`,
  `Popover`, `QRCode`, `Barcode`, `DataMatrix` and `custom`) and accepted thirteen names the
  registry has no widget for, such as `Card`, `Table` and `Avatar`, which render nothing. A
  type is now matched as it is written, as the registry finds it: `datatable` is reported, and
  the message names `DataTable`. A set passed as `knownComponents` may hold the types as they
  are written; names in lower case without punctuation are still accepted there.
- Keep the outcome of a `mutate`, `command`, `download` or `query` when the action that
  follows it fails. A failing `onSuccess` was caught as if the handler had rejected: a write
  the host had accepted got the status `error`, a second response with `success: false`, an
  error snackbar and a run of `onError`. A failing `onError` left a rejected promise that
  nothing handled, and for a `query` its response and its snackbar came twice. A follow-up
  is now an action of its own: one that fails is reported on the event bus as `action-error`
  and to the `onError` of `UIDocumentRenderer` (ADR-0017), and the action before it stays
  what it was.
- Let only the latest run of a `$query` data source write (ADR-0018). An answer that arrived
  after a newer run of the same source was written over it, so an older request that answered
  last put back the older rows; a `query` action and the renderer's own fetch of the source
  both wrote. A run the renderer aborted was written as a failure unless the adapter rejected
  it with an `AbortError`: with `HttpAdapter` the source showed the error `HTTP request was
  aborted` (`network`) after every abort, also when the document was unmounted during a
  request. A new run of a source now aborts the request of the older run in the same store,
  whoever started either, and a run that is replaced or cancelled writes nothing more. A
  `query` action whose run is replaced answers as the newer run ends. An `AbortError` that
  nobody asked for is written as a failure instead of leaving the source `loading`. A run no
  longer leaves a listener on the signal its caller passed: `InMemoryAdapter` added one for
  every query that has a latency and never removed it.
- Fetch a `$query` data source again only when its own resolved query changes, as
  `queries.md` says (ADR-0018). When the query of one source changed, `UIDocumentRenderer`
  aborted the requests of every source and fetched them all again. A new `session` or
  `dataSources` object fetched every source again even when it held the same, so a host that
  renders again on every write of the store and passes `session={{ ... }}` fetched without
  end: every fetch wrote `loading`, the host rendered, and the new object started the next
  fetch. A test counts 93 requests where 3 are needed. A new adapter, a new store and a new
  `dataRefreshToken` still fetch every source again.
- Read from the URL of a list only what the list offers (`parseListQueryParams`). A page or
  page size written as `0`, `-5`, `2.5`, `1e3` or `Infinity`, and any field as the sort, were
  taken as written: `page=0&pageSize=0` opened a list of four records with no rows, and
  `sort=-passwordHash` reached the query of the host. Such a parameter is now left out, and
  the list's own default stands. A page is a whole number from 1 up, and a page size one from
  1 up, or -1 for every row, as the page bar offers. The function takes the capabilities of
  the host as a third argument, `{ hostCapabilities }`: a page size above
  `limits.maxPageSize` comes down to it, and the `sortableFields` of the list's collection in
  `queries` are the only fields that sort it. The parser of the demo console reads URLs the
  same way.
- Keep every change made in `Editor`. Its store kept a map of the nodes beside the tree of the
  document, and the map fell out of step with the tree: adding a sibling after an edit,
  deleting one, or editing the parent took the edit back. Dragging a node in the layer tree
  onto a node under it took the node and all it held out of the document. The map is now
  built from the document after every change, a move into the node's own subtree changes
  nothing, and a change copies only the nodes on its path. An editor opened without a
  document adds widgets to its root (its map started empty, so nothing could be added),
  `addChild` puts the child at the index it is given, and deleting a node forgets what was
  under it and moves a selection from there to the parent.
- Make `expression.schema.json` accept the expressions of `spec/semantics/expressions.md`,
  and only those. It rejected every expression: its root allowed no plain value and no key
  at all (`additionalProperties: false` with no `properties` beside it), and the legacy
  shapes `==`, `!=`, `and` and `or` had the same flaw, so a consumer that validated with it
  could not accept one condition of a shipped document. It let through what the grammar does
  not define: a canonical `op` without its operands or with a key it does not read, such as
  `{"op": "not", "value": ...}`, a `path` that names no render scope, and a `sum` or `avg`
  without a `field`. Each node of the grammar is now one shape with the keys it needs and no
  other. `validate:spec` checks every visibility condition and `$expr` of the shipped
  documents, and the input of every `expression` and `condition` conformance case, against
  it.
- Mark a conformance case whose input is deliberately outside the grammar with
  `"malformed": true`, a new optional field of `conformance-case.schema.json`.
  `validate:spec` fails when `expression.schema.json` accepts such an input, or rejects the
  input of any other `expression` or `condition` case. `condition-operands-not-a-list` is
  marked. `condition-not` wrote its operand under `value`, which `not` does not read, so the
  case negated a missing operand; it now writes `v`, as the grammar does.
- Give every row of a `DataTable` a key of its own. A row was keyed by its `id`, else its
  `name`, else its position, so two rows with the same `id`, or a row with `id` `1` and a row
  without an `id` in position 1, shared a key: React warned, and could keep the state of one
  row for the other or show a row twice. A repeated key now takes a suffix.
- Patched the transitive audit findings of the development toolchain, both through ESLint:
  `cross-spawn` 7.0.6 (GHSA-ghv9-86vm-4v8m) and `minimatch` 11.0.1 (GHSA-cf2h-pxjq-68xw,
  GHSA-c859-jr93-m5j4). The overrides now resolve `cross-spawn` 7.1.2 and `minimatch` 11.0.10,
  and `pnpm audit` reports nothing. The published package uses neither.
- Report the version of the package as `UIDL_RUNTIME_VERSION`, and so as
  `REGISTRY_VERSION.version`. Both said `1.1.0`, a version the package never had. A test now
  holds the constant to `package.json`, so a release that changes the one changes the other. A
  host that stored or compared the old value sees the version go down, from `1.1.0` to the
  `0.x` of the package.
- Render the help desk console in the gallery (`helpdesk-console`, English and Indonesian). It
  was written with a `Card` type, a `text` prop on `Text` and colour names the runtime does not
  have, so the page showed only its two buttons and reported each card as an unknown node. It
  now uses `Column`, `GridView`, `Chart` and `DataTable` and the theme's colour tokens, with the
  same texts and data.
- Render the hospital console in the gallery (`hospital-medika-console`, English and
  Indonesian), which was written the same way and showed only its two buttons as well.
- Render the invoicing console in the gallery (`invoicing-erp-console`). It used node types
  (`Heading`, `Grid`, `Card`, `Input`, `Table`) and actions (`openModal`, `callApi`) the runtime
  does not have, so only its two buttons showed. The buttons now run the host commands
  `invoice.create` and `ledger.sync`, and the filter field writes to state.
- Show the deal board of the English CRM pipeline in the gallery (`crm-pipeline-console`). It
  was a `Kanban` node, a type the runtime does not have; it is now a `KanbanBoard`, as in the
  Indonesian document.
- Make the customer onboarding form in the gallery (`customer-onboarding-form`) a working form.
  Its fields wrote nowhere, its terms were a `Switch`, which shows no label and does not change
  on a click, and its button did nothing. Its colours came from classes the published
  stylesheet does not have, so the title and the description were white on a white page. The
  fields now write to `state.form`, the terms are a `Checkbox`, the button sends the form to the
  host command `account.create`, and the colours are the theme's.
- Ship the 42 classes that the widgets and the recipes use and `uidl-runtime/style.css` did not
  have. `style.css` generates only the classes it lists, and these were not on the list:
  `KanbanBoard` lanes stacked at every width, the `DataTable` index column ran into the first
  column, the row-action menu had no z-index or shadow, the focus rings of the `DataTable` and
  `Drawer` buttons did not show, and the landing, dashboard, tree, wizard, list and report
  recipes wrote widths, a grid, corners, a shadow and a heading size that did nothing. A test
  now builds the stylesheet with the runtime's code as a source and fails on a class that only
  that build has.
- Give the focus ring of the `DataTable` row buttons and the row-action trigger a colour.
  `focus-visible:ring-ring` names a colour the theme does not define, so Tailwind generated
  nothing for it; it is now `focus-visible:ring-blue-500`, as on the `Drawer` close button.
- Style the gallery and example documents only with what the runtime applies. 21 of the 33
  documents the package ships put CSS in `style` keys that `StyleIntent` does not have
  (`gridTemplateColumns`, `backgroundColor`, `flex`, `textAlign`), which the renderer drops, or
  wrote hex colours and classes that `uidl-runtime/style.css` does not have; the SaaS metrics
  dashboard (`saas-metrics-dashboard`) was styled throughout with Tailwind classes the
  stylesheet does not have. KPI and feature grids were one column, primary buttons and the SaaS
  dashboard's title and figures were white on a light page, and the slides were not 16:9.
  Colours and radii are now theme tokens, and CSS that `StyleIntent` has no field for is in
  `props.style`. A test fails when a shipped document uses a `style` key that `StyleIntent`
  does not have, or a class that the stylesheet does not have.
- Label each y tick of the bar and line charts apart from its neighbours. The default labels
  rounded every tick to a whole number of its unit, so on an axis with a tick every 500, both
  1500 and 2000 read "2 K", and the order volume axis of the `omnichannel-dist-console` example
  read "1 K" twice. A default label now keeps the decimals that put it within a tenth of a step
  of its tick ("1.5 K"); a `formatY` from the host is called as before. `prefixFormat` takes
  that step as an optional second argument, and without it rounds as it did.
- Space the slides of the slide deck example (`slide-deck`). Its root and its slide template
  are `Column` nodes, which rendered as a plain block, so their `gap-8` and `gap-6` did
  nothing and the slides touched. Both now lay out as flex columns.
- Draw the monthly revenue of the SaaS metrics dashboard in the gallery
  (`saas-metrics-dashboard`) as an area chart, where it showed the text "Interactive Chart
  Visualization Active". Its last month is the $124,592 of the revenue card, 18.2% above the
  month before, as the card's badge says.

### Security

- Refuse `__proto__`, `constructor` and `prototype` as segments of a state path. A document
  action such as `setState` with the path `__proto__.x` wrote to `Object.prototype` and changed
  every object on the host page. A write to such a path now throws the exported
  `InvalidStatePathError` (code `INVALID_STATE`) and changes nothing, a read resolves to
  `undefined`, and a data source with such a name is not fetched, subscribed to or exposed.
- Check every state path an action names, not only `setState.path`: `statusPath`, `errorPath`,
  `fieldErrorsPath` and `resultPath` of `mutate`, `command` and `download`, and
  `api.dataSource`. These fields could overwrite the runtime-owned `state.$data` envelope. A
  path into `$data`, through a prototype key, or one that is empty or not a string is now
  reported as `INVALID_STATE` before the action writes anything or reaches the host handler.
- Select action kinds, expression operators and the `$bind`, `$expr` and `$query` markers by
  the keys a document itself holds. A key that other code on the page left on
  `Object.prototype`, such as `sequence`, used to turn every action into that kind.
- Hold back the props a document must not hand to a widget. The built-in widgets pass the
  props they do not read on to an HTML element, so a document could inject HTML through
  `dangerouslySetInnerHTML`, have a host function called by binding it to a name such as
  `onClick`, write an inline event handler under React 18 with `is` and a lower-case `on…`
  prop, and point a button at a form or dialog of the host page with `form`, `formAction`,
  `popoverTarget` or `commandFor`. No widget receives `dangerouslySetInnerHTML`, `ref`, `key`
  or a handler that a binding resolved to. The built-in widgets also receive no `on…` prop
  other than a function written into the node, no `is`, no form or invoker attribute, and no
  `action` on `Form`. Handlers come from `events`. In development the renderer warns with the
  node and the prop it held back. A host's own widget receives its other props unchanged.

## [0.1.18] - 2026-11-29

### Added
- Add optional `DataTableColumn.width`, a CSS length that fixes a column's width while columns
  without one share the rest. Values that are not a plain length are ignored.
- Add optional `DataTableColumn.wrap`, which wraps long cell text instead of truncating it.
- Add optional `DataTableColumn.hideBelow` (`sm`, `md`, `lg`), which hides a column on narrower
  viewports so a phone keeps the columns that identify the row.
- Export the `DataTableBreakpoint` type.

## [0.1.17] - 2026-11-28

### Added
- Add runtime message catalogs for the text the runtime renders itself: Drawer and Dialog
  close buttons, pagination, empty states, `check` cells, and table, chart, row-action and
  code accessible names. English is the default and unchanged; Indonesian (`id`) is built in.
- Add `RenderOptions.locale` and `RenderOptions.messages`, honoured by `UIDocumentRenderer`
  and `renderUIDocument`. The locale is also the default DataTable number and date format.
- Add `closeLabel` to Drawer and Dialog, declared in the component registry.
- Export `RuntimeMessagesProvider`, `useRuntimeMessages`, `useRuntimeLocale`,
  `resolveRuntimeMessages`, `formatMessage`, the catalogs, and the `RuntimeMessages` type; the
  catalogs and helpers are also exported from `uidl-runtime/recipes`.
- Add `CellFormatOptions.booleanLabels` for `check` cells.

### Changed
- The form recipe emits its lookup loading, error, empty and placeholder text in the compile
  language instead of always in English. Documents compiled with the default `id` language now
  read "Memuat…" and "Pilih …".

### Fixed
- Resolve the row-action menu's portal target when the menu opens instead of reading a ref
  during render, which failed the `react-hooks/refs` lint rule on `main`.

## [0.1.16] - 2026-11-25

### Added
- Add an optional `DataTableColumn.statusColors` map so a `status` column names the pill colour
  of its own labels, in any language. Column entries win over the built-in status colours,
  which stay the fallback.
- Export the `BadgeColor` type.

## [0.1.15] - 2026-11-24

### Added
- Add an optional, localized `DataTable.rowActionPresentation` contract for accessible row action menus.
- Keep per-row visibility checks and action callbacks in the DataTable renderer, without DOM scraping.

## [0.1.14] - 2026-11-02

### Changed
- Render `DataTable` with native table semantics, associated row and column headers, and
  keyboard-operable row-opening controls.

### Fixed
- Make the vertically scrollable DataTable rows a named keyboard-focusable region.

## [0.1.13] - 2026-10-26

### Fixed
- Patched npm package dependencies and transitive audit findings for Vite, Zod, Vitest,
  `undici`, `source-map-js`, `fast-uri`, and `brace-expansion`.
- Updated the reference and workspace-control application builds to use the patched Vite release.

## [0.1.12] - 2026-10-25

### Fixed
- Published the presentation preset catalog and `presentationPreset` protocol exports in the
  package root artifact so npm consumers receive the same public API as the source checkout.

## [0.1.11] - 2026-10-23

0.1.10 was never published; it existed only as locally packed builds, one of which
lacked the row-action condition below. 0.1.11 is the first version built from committed
source that contains every change listed here.

### Added
- Versioned presentation preset catalog with the `dense-business` light/dark preset,
  `presentationPresetCatalog`, `applyPresentationPreset`, and the additive UIDL
  `presentationPreset: { id, version }` reference.
- `DataTable.rowActions[].visibleWhen`: a UIDL expression evaluated per row against `data.row`; a falsey or unevaluable result hides the action for that row.
- `KanbanBoard` accepts a header `badge`.
- Tonal surface container tokens (`surface-container-low`, `surface-container`, `surface-container-high` and their `bg-surface-container-*` semantics) on the default and Meridian light/dark themes, giving host surfaces declared tonal elevation instead of per-component shadow decisions.
- A `theme` conformance class (`conformance/cases/theme/`) resolving token references against the shipped themes: braced refs to CSS custom properties via `tokenRefToCssVar` (now exported), bare paths via `resolveToken`.
- Theme invariant tests in `packages/core/src/theme/__tests__/theme.invariants.test.ts`: every semantics/variant token reference resolves, on-color pairing (`text-on-primary`, `text-inverse`), monotonic radius scale, and ordered tonal surfaces.

### Fixed
- `Text` renders object values (for example an error `{ code, message }`) as readable text instead of throwing.
- `resolveToken` now joins dotted key parts with `-`, matching `tokenRefToCssVar`, so `{primitives.border.width.thin}` resolves like the canonical `{primitives.border.width-thin}` form.
- The default theme's card/textfield/button variants referenced `{primitives.border.width.thin}` / `{primitives.border.width.0}`, which the engine cannot resolve for direct value lookups; they now use the canonical hyphenated keys.

## [0.1.9] - 2026-10-15

### Added
- React-free administration header, section, form, and action compositions with opt-in layout hooks.
- Browser acceptance checks for spacing, contrast, reflow, and host CSS compatibility.

### Fixed
- Pagination controls keep square targets and readable status under host button styles.
- Static administration layouts bound form width, separate fields/actions, and preserve wide line tables.

## [0.1.8] - 2026-10-13

### Fixed
- npm no longer installs React with `uidl-runtime`. 0.1.7 made `react` and `react-dom` optional
  peers but still listed them as dependencies, beside `@dnd-kit/*`, which requires React, so the
  0.1.7 entry below did not hold. The library bundles everything except React, so `@dnd-kit/*`,
  `clsx`, `tailwind-merge`, and `zustand` are now development dependencies, and `zod` (named by
  the type declarations) is the only runtime dependency. A React host installs `react` and
  `react-dom` itself, as a peer requires. `smoke:package` now installs the packed package into an
  empty project and fails if React arrives with it.

## [0.1.7] - 2026-10-13

### Added
- A dashboard KPI's `value` may be a binding (`{ "$bind": "state.$data.open.total" }`) with an
  optional `format`, so a KPI shows what a declared `$query` returned instead of a number the host
  computed before compiling. Literals still print as text. The Java generator does the same.

### Changed
- `react` and `react-dom` are optional peers. `uidl-runtime/recipes` needs neither, and npm no
  longer installs React into a project that only compiles pages (a server, a CLI, Kerangka).

## [0.1.6] - 2026-10-13

0.1.5 was tagged but never published to npm; this release carries its changes as well.

### Added
- `uidl-runtime/catalog/gallery.json` and `uidl-runtime/catalog/<id>.<lang>.json`: nine
  gallery documents (industry consoles, dashboards, an onboarding form) with English and,
  where they exist, Indonesian variants. The English documents move here from UIDL-Builder,
  whose copies had drifted; the build validates every document before publishing it.
- `compileAuthPage`: sign-in, sign-up, forgot-password, and reset-password pages that send
  their values to one allowlisted host command, read a reset token from `route.token`, and
  clear the password from state after the request (ADR-0010).
- `wrapInShell`: puts any page inside a sidebar and top bar; items are gated by
  `session.permissions`, the current route is marked, and sign-out is an allowlisted command.
- `compileLandingPage`: a marketing page from ordered sections (`hero`, `features`, `pricing`,
  `testimonials`, `faq`, `cta`, `signup`); a `signup` section sends an email to one allowlisted
  host command.
- `TextField` `obscureText` is a declared prop, and the React renderer masks the input with
  it, matching Flutter.
- `uidl-runtime/recipes`: the seven page recipes, `compilePage`, and the recipe contract types
  as a separate entry point with no runtime dependencies (no React, no zod). A guard test walks
  the entry's value imports, and `smoke:package` loads it from the packed tarball with nothing
  else installed.

### Fixed
- Lint on `main`: `http.rfc9457.test.ts` used `any` four times, which failed CI before build
  and tests ran.

## [0.1.5] - 2026-10-11

### Added
- Native Flutter DataAdapter implementations (`runtime-flutter/lib/data/`):
  - `InMemoryDataAdapter` with query path routing, mock responses, and seed data support.
  - `HttpDataAdapter` for remote REST querying with headers, query parameters, timeout handling, and RFC 9457 Problem Details error translation.
- Native Flutter Theme Presets (`runtime-flutter/lib/theme/presets.dart`):
  - Canonical `UidlThemePreset` and `UidlPresets` supporting `defaultLight`, `defaultDark`, `meridianLight`, and `meridianDark`.
  - Converter to Flutter `ThemeData` with brightness, typography, and Material 3 support.
- Comprehensive unit test suites for Flutter DataAdapter and Theme Presets.

## [0.1.4] - 2026-09-16

### Added
- Additive `action-exec` conformance cases that execute `setState` (write and `$data` reject) on React, Flutter, and Android.
- HttpAdapter host proof: the same `$query` invoice-list document renders against the mock HTTP server.
- Flutter DataTable, Chart, Dialog, KanbanBoard, TreeView, Drawer, and code marks from document props.
- Android host-agnostic tree exposing DataTable/Chart/Dialog/Kanban/Tree/QR/Drawer text for JVM tests.
- Full 37-widget catalog registration on Flutter and the Android tree.

### Changed
- Conformance corpus is 57 active cases. Existing `action` fixtures remain schema-accept.
- `spec/README.md` no longer claims a `packages/react-native` package.

### Fixed
- Document `setState` targeting `$data.*` is rejected with `INVALID_STATE` (store API still writable for the query runner).
- Flutter `unknown-action` asserts `UNKNOWN_ACTION`.
- Publish workflows build the library before tests (GitHub Packages v0.1.3 mirror timeout).

## [0.1.3] - 2026-09-16

### Added
- Native Android Kotlin runtime (`runtime-android/`) implementing offline AST parsing, dot-notation `BindingResolver`, depth-limited `ExpressionEvaluator` with reference equality and numeric normalization, `ActionDispatcher`, and Jetpack Compose component contracts.
- Native Flutter runtime (`runtime-flutter/`) with reactive state binding, dynamic widget renderer, and cross-platform conformance suite.
- Java UIDL generator library (`server/uidl-generator/`) supporting 7 canonical page recipes, capability validator, and semantic ID generation.
- Quarkus REST server (`server/uidl-server/`) providing HTTP compilation, validation, and health check endpoints.
- AI UIDL generation and validation pipeline with semantic bounds and safety checks (`validateSemantic.ts`, `aiPipeline.ts`).
- Standalone CLI compiler binary `bin/compile.mjs` (`uidl-compile`).
- Telemetry metrics collector (`MetricsCollector`) for compiler execution latency, percentile calculations (p50/p95), AST node counts, hierarchy depth, and in-flight query deduplication hit ratios.
- Compiler performance and throughput benchmarking harness (`scripts/benchmark-compilers.mts`) verifying >350,000 ops/sec across all 7 page recipes (`npm run bench:compilers`).
- Automated multi-platform test matrix in GitHub Actions CI testing Node.js, Java, Quarkus, Android Kotlin, and Flutter runtimes.
- Companion workspace control application (`apps/workspace-control`).
- Cross-platform conformance suite expanded to 55 test cases across 7 domains.

## [0.1.2] - 2026-09-15

### Added
- Manual GitHub Actions smoke test for installing and importing the GitHub Packages mirror.
- GitHub Actions workflow for publishing the public npm package with npm Trusted Publishing
  and OIDC.
- Manual GitHub Actions smoke test for installing and importing the public npm package.

### Changed
- GitHub Packages mirror publishing now requires an explicit version on manual dispatch.
- GitHub Packages mirror publishing now disables package-manager cache in the release job.
- GitHub Packages mirror publishing now waits for the public npm package and refuses to
  overwrite an existing mirror version.
- Manual publish dispatches now require the default branch.
- Documented npm authentication for installing the GitHub Packages mirror.
- Documented the release automation and npm trusted publisher settings.

### Fixed
- Renamed the ESLint flat config to `eslint.config.mjs` so lint runs without Node module-type
  warnings while preserving the package's CommonJS-compatible publish shape.

## [0.1.1] - 2026-09-13

### Added
- `repository`, `homepage`, `bugs` and `author` fields in `package.json`, so the npm
  package page links back to this repository.

### Fixed
- Normalized the `uidl-validate` bin path (dropped a redundant leading `./`).

## [0.1.0] - 2026-09-13

Initial public release.

### Added
- Schema-driven UIDL document model (`DocumentSchema`) covering layout, state, queries,
  bindings, events and actions.
- `UIDocumentRenderer` and component registry for rendering validated documents.
- A single `DataAdapter` seam for reads, with in-memory and HTTP implementations.
- A fail-closed `mutate` action boundary for writes, delegated to a host-supplied handler.
- List, form, report, dashboard, settings, tree and wizard compiler recipes.
- Meridian: a full double-entry accounting reference (chart of accounts, sales and purchase
  cycles, journal entries, payments, stock ledger, POS shifts, General Ledger, Trial Balance,
  Profit and Loss, Balance Sheet).
- Eleven industry reference consoles: shoe retail POS, school finance, manufacturing, food
  roasting, EPC contracting, CRM, cooperative/BMT, hospital, medical device, omnichannel
  distribution, and helpdesk.
- Bilingual (Indonesian/English) reference interface.
- JSON Schema exports for the document, action, theme-presets and design-tokens contracts.
- `uidl-validate` CLI for validating UIDL documents against the schema.

[Unreleased]: https://github.com/hi-donwi/UIDL-Runtime/compare/uidl-runtime-v0.5.0...HEAD
[0.5.0]: https://github.com/hi-donwi/UIDL-Runtime/compare/uidl-runtime-v0.4.2...uidl-runtime-v0.5.0
[0.4.2]: https://github.com/hi-donwi/UIDL-Runtime/compare/uidl-runtime-v0.4.1...uidl-runtime-v0.4.2
[0.4.1]: https://github.com/hi-donwi/UIDL-Runtime/compare/uidl-runtime-v0.4.0...uidl-runtime-v0.4.1
[0.4.0]: https://github.com/hi-donwi/UIDL-Runtime/compare/uidl-runtime-v0.3.0...uidl-runtime-v0.4.0
[0.3.0]: https://github.com/hi-donwi/UIDL-Runtime/compare/uidl-runtime-v0.2.1...uidl-runtime-v0.3.0
[0.2.1]: https://github.com/hi-donwi/UIDL-Runtime/compare/uidl-runtime-v0.2.0...uidl-runtime-v0.2.1
[0.2.0]: https://github.com/hi-donwi/UIDL-Runtime/compare/v0.1.18...uidl-runtime-v0.2.0
[0.1.18]: https://github.com/hi-donwi/UIDL-Runtime/compare/v0.1.17...v0.1.18
[0.1.17]: https://github.com/hi-donwi/UIDL-Runtime/compare/f664e007f97826119868ad83d60ab91f52c3f2e9...v0.1.17
[0.1.16]: https://github.com/hi-donwi/UIDL-Runtime/compare/73ac45a305e22fe86b2b4a19b435a5d973550bbe...f664e007f97826119868ad83d60ab91f52c3f2e9
[0.1.15]: https://github.com/hi-donwi/UIDL-Runtime/compare/v0.1.14...73ac45a305e22fe86b2b4a19b435a5d973550bbe
[0.1.14]: https://github.com/hi-donwi/UIDL-Runtime/compare/v0.1.13...v0.1.14
[0.1.13]: https://github.com/hi-donwi/UIDL-Runtime/compare/v0.1.12...v0.1.13
[0.1.12]: https://github.com/hi-donwi/UIDL-Runtime/compare/v0.1.11...v0.1.12
[0.1.11]: https://github.com/hi-donwi/UIDL-Runtime/compare/v0.1.9...v0.1.11
[0.1.4]: https://github.com/hi-donwi/UIDL-Runtime/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/hi-donwi/UIDL-Runtime/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/hi-donwi/UIDL-Runtime/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/hi-donwi/UIDL-Runtime/releases/tag/v0.1.1
[0.1.0]: https://github.com/hi-donwi/UIDL-Runtime/releases/tag/v0.1.0
