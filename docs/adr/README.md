# Architecture Decision Records

One file per decision, numbered sequentially, never deleted. A superseded ADR stays and
points at its replacement — the reasoning is what makes the history useful.

Template: the sections of the latest ADR. A header with its status and date, then Context,
Decision, Alternatives and Consequences.

## When to write one

- Choosing between technologies or approaches with lasting consequences
- Promoting a spec semantics file from Draft to Approved
- Anything that will make someone ask "why is it like this?" in six months
- Every answer that comes back from the client kick-off

An ADR with no rejected alternatives records a preference, not a decision.

## Index

| # | Title | Status | Date |
|---|---|---|---|
| [0001](0001-mutations-semantics-approved.md) | Approve mutations semantics for UIDL spec v1 | Accepted | 2026-09-15 |
| [0002](0002-error-taxonomy-approved.md) | Approve the error taxonomy (errors.md) | Accepted | 2026-09-15 |
| [0003](0003-actions-approved.md) | Approve the action vocabulary — add `download` | Accepted | 2026-09-15 |
| [0004](0004-lifecycle-approved.md) | Approve the document lifecycle (lifecycle.md) | Accepted | 2026-09-15 |
| [0005](0005-query-action-approved.md) | Approve the `query` action | Accepted | 2026-09-15 |
| [0006](0006-events-approved.md) | Approve the events semantics (events.md) | Accepted | 2026-09-15 |
| [0007](0007-state-semantics-approved.md) | Approve the state semantics + `$data` envelope (state.md) | Accepted | 2026-09-15 |
| [0008](0008-queries-approved.md) | Approve the queries semantics (queries.md) | Accepted | 2026-09-15 |
| [0009](0009-style-approved.md) | Approve the style semantics (style.md) | Accepted | 2026-09-15 |
| [0010](0010-presentation-presets-are-recipes.md) | Presentation presets are recipes; auth, shell, and landing sit beside the seven | Accepted | 2026-10-12 |
| [0011](0011-opt-in-administration-layouts.md) | Opt-in administration compositions and stable control geometry | Accepted | 2026-10-15 |
| [0012](0012-host-integration-for-generated-modules-and-exported-apps.md) | Host integration for generated business modules and exported standalone apps (UX-01 to UX-08) | Proposed | 2026-10-16 |
| [0013](0013-reserved-path-segments-and-guarded-action-paths.md) | Reserve prototype keys in paths and guard every state path an action writes | Accepted | 2026-12-04 |
| [0014](0014-props-are-data.md) | Props are data, and the renderer holds back what is not | Accepted | 2026-12-04 |
| [0015](0015-one-runtime-per-mounted-document.md) | A mounted document keeps one event bus, one interpreter and its own state | Accepted | 2026-12-04 |
| [0016](0016-state-writes-copy-along-the-path.md) | A state write copies along its path and changes nothing in place | Accepted | 2026-12-04 |
| [0017](0017-a-failing-document-shows-a-fallback.md) | A document that fails shows a fallback and tells its host | Accepted | 2026-12-04 |
| [0018](0018-only-the-latest-run-of-a-data-source-writes.md) | A data source runs again when its query changes, and only its latest run writes | Accepted | 2026-12-04 |
| [0019](0019-a-node-renders-again-when-what-it-shows-changes.md) | A mounted document renders a node again only when what it shows changes | Accepted | 2026-12-04 |
| [0020](0020-a-long-data-table-renders-the-rows-near-the-screen.md) | A long DataTable renders the rows near the screen | Accepted | 2026-12-04 |
| [0021](0021-an-app-bundles-only-the-modules-it-uses.md) | An app bundles only the modules it uses | Accepted | 2026-12-04 |
| [0022](0022-the-package-is-built-for-baseline-widely-available.md) | The package is built for the browsers of Baseline Widely Available | Accepted | 2026-12-05 |
| [0023](0023-row-and-column-lay-out-as-flex-by-default.md) | Row and Column lay out as flex by default | Accepted | 2026-12-05 |
| [0024](0024-the-flutter-runtime-hands-its-host-the-requests-the-spec-writes.md) | The Flutter runtime hands its host the requests the spec writes | Accepted | 2026-12-06 |
| [0025](0025-the-rust-runtime-does-no-input-or-output.md) | The Rust runtime does no input or output | Accepted | 2026-12-23 |
| [0026](0026-a-document-renders-a-limited-number-of-nodes.md) | A document renders a limited number of nodes | Accepted | 2026-12-23 |
| [0027](0027-every-runtime-shows-the-same-nodes.md) | Every runtime shows the same nodes | Accepted | 2026-12-23 |
| [0028](0028-a-state-path-may-start-with-its-scope.md) | A state path may start with its scope | Accepted | 2026-12-23 |
| [0029](0029-a-component-takes-parameters.md) | A component takes parameters and has variants | Accepted | 2026-12-25 |
