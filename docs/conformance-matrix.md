# UIDL Multi-Platform Conformance Matrix

This document defines the cross-platform specification compliance, test coverage, and runtime capabilities across all official UIDL Runtime implementations.

---

## 1. Runtime Platform Matrix

The UIDL specification guarantees deterministic, identical behavior across web, mobile, desktop, and server environments. Each runtime consumes the same JSON UIDL documents and validates them against the canonical spec schemas.

| Capability / Seam | Web / React (`packages/core`) | Android Native (`runtime-android`) | Flutter Native (`runtime-flutter`) | Rust (`runtime-rust`) | Server Generator (`server/uidl-generator`) |
|---|---|---|---|---|---|
| **Language & Tooling** | TypeScript 7 / Node 22, 24 or 26 | Kotlin 2.1 / Java 21 / Maven | Dart 3.11 / Flutter stable | Rust 1.85 or later / Cargo | Java 21 / Jackson / Maven |
| **AST Parser & Validator** | Zod Schema + JSON Schema | Jackson ObjectMapper + Typed AST | Dart `jsonDecode` + Model Parsers | `serde_json` + shape checks | Jackson 2.18 + Fluent Builders |
| **Dot-Notation Bindings** | `resolvePath` (state, data, session) | `BindingResolver.resolve` | `BindingResolver.resolvePath` | `Scope::resolve` | Java Model Properties |
| **Declarative Expressions** | `evaluate` recursive AST | `ExpressionEvaluator.evaluate` | `ExpressionEvaluator.evaluate` | `evaluate` | N/A (Server produces AST) |
| **Condition Evaluation** | Boolean truthiness coercion | Boolean truthiness coercion | Boolean truthiness coercion | Boolean truthiness coercion | Conditional block generation |
| **Action Dispatcher** | `ActionInterpreter` | `ActionDispatcher` | `ActionDispatcher` | `Runtime::run` and `Runtime::settle` | N/A |
| **UI Rendering Engine** | React 18/19 + Tailwind v4 | Jetpack Compose abstraction | Flutter Widget Tree | `RenderedNode` tree, drawn by the host | N/A (JSON emitter) |
| **Telemetry & Metrics** | `MetricsCollector` (p50/p95) | Microbenchmark harness | Latency and frame timers | `cargo run --release --example scale` | Quarkus Micrometer / OTel |
| **Conformance Test Runner** | Vitest (`conformance.test.ts`) | JUnit 5 (`ConformanceRunnerTest.kt`) | Flutter Test (`conformance_test.dart`) | Cargo (`tests/conformance.rs`) | JUnit 5 (`ConformanceRunnerTest.java`) |
| **Conformance Pass Rate** | **139 / 139** | **139 / 139** | **139 / 139** | **139 / 139** | 11 of the 139: the 3 `DOCUMENT_VALIDATION` error cases and the 8 theme cases, beside its compiler tests |

Each runtime runner takes every case of `conformance/cases/` whose `status` is `active`, and all
139 are. Vitest reports 140 tests for `conformance.test.ts`: the 139 cases and one that reports the
size of the corpus. The Java generator's `ConformanceRunnerTest` has 4 tests: one walks the error
cases that expect `DOCUMENT_VALIDATION`, one the theme cases, and two check its compilers and the
token references they emit.

Existing `action` cases remain schema-accept. The `action-exec` cases (9) run `setState`.

Action fixtures assert vocabulary/schema accept, not execution. Android and Flutter also run each of them, with an event as input, and compare what the handlers of the host receive and what the state holds (`validate` does nothing on Flutter yet). Render fixtures list the nodes a document shows (`spec/semantics/rendering.md`), and each runner compares ids, types, order and the named props: React from what the components of a recording registry put into the page, on both of its render paths; Flutter from `renderNodes` and from the widgets it builds for them; Android from its `UidlRenderedNode` tree; Rust from its `RenderedNode` tree. Event fixtures fire the events of a shown document one after another and compare the whole state after the last one; each runner calls the handler that a tap calls.

---

## 1.1 Widget capability matrix

Honest coverage of the 38 React `defaultWidgets` types. Native columns mean the type is registered and exposes the same document data (labels, rows, titles, encoded values). Pixel-identical React charts/QR encoders are still out of scope. ListView/GridView match React: they are child containers, not DataTable. The Rust runtime draws nothing: it resolves a node of each of these types and hands it to its host.

| Widget | Web / React | Flutter | Android Compose tree |
|---|---|---|---|
| Container | implemented | implemented | implemented |
| Row | implemented | implemented | implemented |
| Column | implemented | implemented | implemented |
| Stack | implemented | implemented | implemented |
| Spacer | implemented | implemented | implemented |
| Divider | implemented | implemented | implemented |
| Text | implemented | implemented | implemented |
| Icon | implemented | implemented | implemented |
| Image | implemented | implemented | implemented |
| Button | implemented | implemented | implemented |
| Badge | implemented | implemented | implemented |
| DescriptionList | implemented | not registered | not registered |
| TextField | implemented | implemented | implemented |
| Checkbox | implemented | implemented | implemented |
| Switch | implemented | implemented | implemented |
| Slider | implemented | implemented | implemented |
| Select | implemented | implemented | implemented |
| Textarea | implemented | implemented | implemented |
| RadioGroup | implemented | implemented | implemented |
| Form | implemented | implemented | implemented |
| ListView | implemented | implemented | implemented |
| GridView | implemented | implemented | implemented |
| DataTable | implemented | implemented | implemented |
| PageBar | implemented | implemented | implemented |
| Chart | implemented | implemented | implemented |
| KanbanBoard | implemented | implemented | implemented |
| TreeView | implemented | implemented | implemented |
| Sidebar | implemented | implemented | implemented |
| Navbar | implemented | implemented | implemented |
| Toolbar | implemented | implemented | implemented |
| Drawer | implemented | implemented | implemented |
| Panel | implemented | implemented | implemented |
| Popover | implemented | implemented | implemented |
| Dialog | implemented | implemented | implemented |
| Snackbar | implemented | implemented | implemented |
| QRCode | implemented | implemented | implemented |
| Barcode | implemented | implemented | implemented |
| DataMatrix | implemented | implemented | implemented |

### Members that only the React runtime reads

A native runtime takes a document with these members and does not act on them.

| Member | What a native runtime does today | What the document author does |
|---|---|---|
| `Button.confirm`, and `StateTransition.confirm` of the form recipe | **Runs `onClick` at once, without asking** | Does not send a destructive action to a native target this way. Asks with a `Dialog` bound to state, whose own button runs the action |
| `$query` filter `omitWhenEmpty` | Sends the filter with its empty value | Leaves the filter out of the document, or lets the host drop empty values |
| `format: "decimal"` | Show the stored string without grouping | Sends the formatted text in the rows |
| Page composition by class hooks (`uidl-list-page`, `uidl-shell` and the others) | Ignore them; native screens keep their own spacing. The Java generator emits none | Needs no change: they alter how a node looks, not what it does |
| `DescriptionList` | Shows no facts, because the type is not registered | Uses `Text` nodes |
| `DataTable` `valueLabels`, `narrowLayout`, `status`, `sortable` | Shows stored values in plain columns | Sends display text in the rows |
| `Sidebar` `collapsible`, control `help`, `required` and `valueType`, `Button` `loading` and `danger` | Ignores them | Needs no change: they alter how a node looks, not what it does |

---

## 2. Conformance Test Suite (Spec v1)

All conformance test cases are stored as declarative JSON fixtures in `conformance/cases/` under 10 canonical domains. Every official runtime must execute these cases without deviation.

### 2.1 Summary by Domain

| Domain | Active Cases | Status | Primary Test Assertions |
|---|---|---|---|
| `expression` | 58 | Active | Every operator, canonical and legacy, and the aggregates `sum`, `avg` and `count`; which values read as a number (text, hexadecimal text, booleans, `null`, a list of one) and which do not; a missing value beside `null`; results that are not finite; operands of the wrong kind; an expression nested to the limit of 64 and one level deeper; malformed nodes |
| `condition` | 10 | Active | Boolean truthiness coercion (an empty list and an empty object are true), compound logical predicates (`and`, `or`, `not`), direct booleans, a malformed condition that evaluates to `false` |
| `binding` | 11 | Active | Dot-notation paths under `state`, `local`, `session`, `route` and `data`; the position of an item in a list; the reserved `$data` namespace; a missing path, a reserved segment, an unknown scope and a scope without a path resolve to nothing |
| `action` | 11 | Active | Fixed action vocabulary: `navigate`, `setState`, `api`, `command`, `mutate`, `query`, `download`, `showDialog`, `showSnackbar`, `validate`, `sequence` with conditionals |
| `action-exec` | 9 | Active | `setState` runs: it writes a value, an object and the result of an expression, at a path with or without its scope, into an item of a list and after the last one, and it refuses a path under `$data`, one with a reserved segment and a scope without a path |
| `error` | 6 | Active | Fail-closed validation: `UNSUPPORTED_VERSION`, `MALFORMED_VERSION`, `DOCUMENT_VALIDATION` (missing root, missing version, bad node), `UNKNOWN_ACTION` |
| `render` | 20 | Active | The nodes a document shows, with ids, order and props: bindings, hidden nodes, repeats (nested, without rows, hiding single items), slots, definitions (nested, repeated), their parameters (defaults, passed on, in expressions and repeats, data that looks like a binding) and variants, and the rows of a data source |
| `event` | 4 | Active | The state after events of a shown document: parameters in the fields of an action, actions as a parameter, the row and the place an action reads, and data that looks like an action or a path |
| `data` | 2 | Active | Reactive data source resolution: inline arrays, unstarted query descriptors |
| `theme` | 8 | Active | Token references against the exported themes in `conformance/themes/`: primitive, semantic and typography values, and `{...}` references as CSS variables |
| **Total** | **139** | **All Active** | **Every case passes on the TypeScript, Android, Flutter and Rust runtimes** |

---

### 2.2 Complete Case Inventory

#### Expression Domain (`conformance/cases/expression/`)
1. `add-subtract.json`: Verifies nested addition and subtraction with precedence.
2. `multiply.json`: Verifies multi-operand multiplication.
3. `divide-normal.json`: Verifies floating-point division.
4. `divide-zero.json`: Verifies divide-by-zero returns `null` safely without runtime panic.
5. `gt-numeric.json`: Verifies numeric greater-than comparison.
6. `gte-equal.json`: Verifies numeric greater-than-or-equal comparison.
7. `lt-string-numeric.json`: Verifies stringified numeric comparisons.
8. `lte-less.json`: Verifies numeric less-than-or-equal comparison.
9. `canonical-eq.json`: Verifies that `eq` is strict: the number `1` and the string `"1"` are not equal.
10. `canonical-neq.json`: Verifies inequality between distinct values.
11. `eq-objects-reference.json`: Verifies that `eq` compares objects by reference: two separate `{"x": 1}` objects are not equal.
12. `contains-string.json`: Verifies substring existence checks.
13. `contains-array.json`: Verifies array element membership checks.
14. `startsWith.json`: Verifies string prefix matching.
15. `coalesce.json`: Verifies first non-null fallback resolution.
16. `canonical-coalesce.json`: Verifies the canonical `op` form of coalesce.
17. `canonical-if.json`: Verifies ternary conditional branching.
18. `canonical-and.json`: Verifies logical AND.
19. `canonical-or.json`: Verifies logical OR.
20. `canonical-not.json`: Verifies logical negation.
21. `legacy-and.json`: Verifies backward-compatible array-based AND expressions.
22. `expr-wrapper.json`: Verifies unnesting of `{"$expr": ...}` wrapper nodes.

#### Condition Domain (`conformance/cases/condition/`)
1. `false.json`: Verifies that the literal `0` is false (truthiness coercion).
2. `gt.json`: Verifies condition evaluation of comparison expressions.
3. `condition-eq.json`: Verifies equality predicate in condition context.
4. `condition-neq.json`: Verifies inequality predicate in condition context.
5. `condition-and.json`: Verifies compound logical AND in condition context.
6. `condition-or.json`: Verifies compound logical OR in condition context.
7. `condition-not.json`: Verifies negation in condition context.
8. `operands-not-a-list.json`: Verifies that a malformed condition, an operator whose operands are not a list, evaluates to `false`.

#### Binding Domain (`conformance/cases/binding/`)
1. `bind-local.json`: Resolves local scope variables (`local.row.title`).
2. `bind-session.json`: Resolves session properties (`session.token`).
3. `bind-route.json`: Resolves route parameters (`route.id`).
4. `bind-data-reserved.json`: Resolves a path through the reserved `$data` segment (`state.$data.items.status`).
5. `deep-nested.json`: Resolves a nested state path (`state.user.name`).
6. `missing.json`: Verifies safe fallback to `null` on missing paths without throwing.

#### Action Domain (`conformance/cases/action/`)
1. `navigate.json`: Navigation to internal routes or external URLs.
2. `set-state.json`: Mutation of document-level reactive state variables.
3. `api.json`: Invocation of HTTP/REST endpoints through host adapters.
4. `command.json`: A host command with a name and a payload.
5. `mutate-resolvable.json`: Mutation request whose record id and payload are bindings.
6. `query-target.json`: Targeted query triggering.
7. `download-resolvable.json`: File download with a filename and the state paths that receive its status and error.
8. `show-dialog.json`: Declarative modal dialog presentation.
9. `show-snackbar.json`: Transient toast notification presentation.
10. `validate.json`: Client-side form or document validation trigger.
11. `sequence-if.json`: Multi-step sequential action flow with conditional branching.

#### Action Execution Domain (`conformance/cases/action-exec/`)
1. `set-state-writes.json`: `setState` writes `count`, and the run reports success.
2. `set-state-rejects-data.json`: `setState` into a path under `$data` fails with `INVALID_STATE` and leaves the state as it was.

#### Error Domain (`conformance/cases/error/`)
1. `document-missing-version.json`: Rejection of document missing required `version` property.
2. `unsupported-version.json`: Rejection of document with major version higher than runtime support.
3. `malformed-version.json`: Rejection of a malformed version string (`v1`).
4. `document-missing-root.json`: Rejection of document without a valid `root` container node.
5. `document-bad-node.json`: Rejection of a root node that has neither an `id` nor a `type`.
6. `unknown-action.json`: Fail-closed execution when encountering unrecognized action names.

#### Render & Data Domains (`conformance/cases/render/` & `conformance/cases/data/`)
1. `text-column.json`: Document rendering with layout containers and typography nodes.
2. `inline-array.json`: Data source with static array payloads passed through without mutation.
3. `query-descriptor.json`: Data source descriptor with pending status resolving to safe empty state.

4. `render-params*.json`, `render-variants.json`: What an instance gives to its component, and what a choice changes.

#### Event Domain (`conformance/cases/event/`)
1. `event-params.json`: A component is told which state path it writes, and what.
2. `event-action-params.json`: Actions of an instance take the place of a parameter, also through a second component.
3. `event-params-in-rows.json`: An instance in a repeat acts on its own row.
4. `event-params-are-data.json`: Data from the state never becomes an action, a path or a binding.

#### Theme Domain (`conformance/cases/theme/`)
1. `theme-cssvar-border-width.json`: The reference `{primitives.border.width-thin}` becomes `var(--border-width-thin)`.
2. `theme-cssvar-dotted-tolerance.json`: The dotted spelling `{primitives.border.width.thin}` becomes the same CSS variable.
3. `theme-cssvar-text-ref.json`: A color reference of the Meridian light theme becomes `var(--color-text-secondary)`.
4. `theme-resolve-primitive-value.json`: A primitive token resolves to its value (`1px`).
5. `theme-resolve-semantic-color-holder.json`: A semantic color resolves to the primitive reference it holds.
6. `theme-resolve-surface-container-dark.json`: A surface color resolves in the default dark theme.
7. `theme-resolve-surface-container-low.json`: A surface color resolves in the default light theme.
8. `theme-resolve-typography-token.json`: A semantic typography token resolves to its font, size, weight, line height and letter spacing.

---

## 3. How to Run the Conformance Suites

### TypeScript / React Runtime
```bash
# Run all conformance cases via Vitest
npm test -- packages/core/src/conformance

# Validate JSON Schemas, conformance fixtures, and shipped documents
npm run validate:spec
```

### Android Native Kotlin Runtime
```bash
cd runtime-android
./mvnw test -Dtest=ConformanceRunnerTest
```

### Flutter Native Dart Runtime
```bash
cd runtime-flutter
flutter pub get
flutter test test/conformance_test.dart
```

### Rust Runtime
```bash
cd runtime-rust
cargo test --test conformance
```

### Java UIDL Generator
```bash
cd server/uidl-generator
./mvnw test -Dtest=ConformanceRunnerTest
```

---

## 4. Conformance Certification Standard

A runtime is certified as **UIDL Spec v1 Conformance Ready** when:
1. It passes all active test fixtures in `conformance/cases/` with 0 failures and 0 skipped tests.
2. All numeric comparisons normalize integer vs floating-point representations uniformly.
3. Any unresolved or missing binding paths fail gracefully to `null` rather than raising uncaught exceptions.
4. Action interpreters fail closed upon encountering unrecognized action names, returning an RFC 9457 compliant error structure.
5. Version guards reject unsupported or malformed schema versions before AST execution begins.
