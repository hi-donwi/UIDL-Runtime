# Conformance

Machine-checkable test cases: one JSON file per behaviour, an `expected` value, and
(optionally) a render scope (`context`). Active cases run automatically in the
reference runtime's test suite; planned cases are authored and committed but skipped.

## Structure

```
conformance/
  schema/
    conformance-case.schema.json   ← the JSON Schema a case must validate against
  cases/
    expression/   ← evaluate() with null context → expected value
    binding/      ← resolvePath() over a partial scope → expected value
    condition/    ← evaluate() treated as a boolean → expected true/false
    action/       ← ActionSchema must accept the action (the runtime's fixed vocabulary)
    action-exec/  ← document setState is executed; expected is {ok, state, code?}
    error/        ← input that must fail, mapped to an error code (document validation and the
                    version guard are active; unknown-action is active via ActionInterpreter.run)
    render/       ← the nodes a document shows: ids, types, order and props (rendering.md)
    event/        ← events of a shown document happen; expected is the state after them
    data/         ← createRenderContext() resolves the dataSource entry (inline array → as-is;
                    unstarted $query → [])
    theme/        ← the theme engine resolves a token reference (braced ref → CSS custom
                    property via tokenRefToCssVar; bare path → primitive/semantic value)
  themes/
    <theme>.json  ← shipped theme token data, generated from the reference runtime's
                    presets (`pnpm export:themes`); every harness resolves theme cases
                    against these files
```

## Running

- `npx vitest run packages/core/src/conformance`: reads all `active` cases and
  executes them with the reference runtime.
- `cargo test --test conformance` in `runtime-rust`: executes the same cases with the Rust
  runtime. It counts them by class, so a case added here needs a new count there.
- `node scripts/validate-spec.mjs`: validates every `*.schema.json` against itself,
  validates the 25 real shipped documents against `document.schema.json`, validates
  every conformance case against the case schema, checks every expression against
  `expression.schema.json` (each visibility condition and `$expr` of those documents,
  and the input of each expression and condition case) and the document of each render
  and event case, and validates every theme under
  `themes/` against `theme.schema.json`.
- `npx vitest run packages/core/src/theme`: guards that `themes/*.json` still mirrors
  the TypeScript presets; regenerate deliberately with `pnpm export:themes` after
  changing a preset.

## Adding a case

1. Create a new JSON file under the appropriate `class` directory.
2. Follow the schema: `$schema`, `id`, `class`, `status`, `spec`, `input`, `context`,
   `expected`. Expression/condition cases use an empty `context: {}`.
3. Run `node scripts/validate-spec.mjs` to validate the case is well-formed.
4. Run `npx vitest run packages/core/src/conformance` to confirm it passes.

## Case rules

- An active case evaluates `input` over `context` with the reference runtime and
  compares the result to `expected`. `undefined` cannot round-trip as JSON so
  binding-missing cases use `null` in `expected` — the harness coerces to `undefined`
  during comparison.
- `error`-class active cases: `DOCUMENT_VALIDATION` asserts `input` (a document) fails
  `DocumentSchema`; `UNSUPPORTED_VERSION`/`MALFORMED_VERSION` call the version guard
  (`assertSupportedDocumentVersion`) on `input.version` and assert the raised
  `DocumentVersionError.code`; `UNKNOWN_ACTION` runs the action through
  `ActionInterpreter.run` and asserts `ok: false` with code `UNKNOWN_ACTION`.
- `action`-class active cases assert `ActionSchema` (the runtime's fixed vocabulary)
  accepts `input`. They do **not** execute the action.
- `action-exec`-class active cases run `input` against `context.state` and compare
  `{ ok, state, code? }`. Existing `action` fixtures stay schema-accept.
- `theme`-class active cases take `input: {theme, ref}` over a shipped theme and assert either the
  CSS custom property (`{...}` braced refs) or the resolved value (`resolveToken`). The theme
  named by `input.theme` must exist as `themes/<theme>.json`; a case naming a theme with no
  exported file fails on every harness.
- `data`-class active cases take `input: {key, config}` and assert `createRenderContext`
  resolves the dataSource to `expected` (inline array → as-is; a `$query` that has never
  started → `[]`).
- `render`-class active cases take a full UIDLDocument as `input`. `expected` lists exactly the
  nodes that are shown, in their order: `id`, `type`, the `props` the case is about (a prop it does
  not name is not compared, and `null` stands for a prop without a value) and `children`, which are
  the children and then the content of the slots, left out when there are none. `true` asks only
  that the document renders.
- `event`-class active cases take a full UIDLDocument as `input` and `context: {fire: [...]}`, the
  events that happen, in order. Each names a node by the id it is shown with, and the event, which
  is `onClick` and carries no value. A case fires an event again on what is shown after the ones
  before it. `expected: {state}` is the whole state of the document after the last one, without
  what the runtime keeps under `$data`. An event of a node that has no actions does nothing.
- A planned case is committed to the `cases/` tree with `"status": "planned"` so its
  expected shape is visible before the harness covers it. The harness skips planned
  cases.
- A case `id` is a short lowercase-kebab string and should be unique across all
  classes.
- `input` is an expression tree (for `expression`/`condition`), a `{"$bind": "<path>"}`
  leaf (for `binding`), an action (for `action`), a full UIDLDocument (for `render`
  and `event`), or a `{key, config}` dataSource entry (for `data`).
- The input of an `expression` or `condition` case validates against
  `expression.schema.json`. A case whose input is deliberately outside the grammar of
  `expressions.md`, to show that the runtime still evaluates it as `expected` says, carries
  `"malformed": true`, and the schema must reject that input. `validate-spec.mjs` checks both.