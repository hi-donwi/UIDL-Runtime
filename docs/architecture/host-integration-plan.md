# Site, portal and editor integration

**Planning draft · 29 December 2026.** Baseline [UIDL Runtime 0.4.2](../../package.json) at `54a7055`, with [Kerangka 0.10.0](https://github.com/hi-donwi/Kerangka/blob/bb6c855/packages/cli/package.json) at `bb6c855`. This plan proposes review steps. It does not change the spec, publish an entry point or approve [ADR-0012](../adr/0012-host-integration-for-generated-modules-and-exported-apps.md), which is still proposed.

Start with one public form. Reuse its page and validation infrastructure for a catalog and a signed-in order area. Publish a second site with different content, locale and theme while preserving the same product identifiers. A host may stop at the catalog. A checkout, a community, a subscription or an assistant is independently optional.

## Existing boundaries

| Surface | Baseline | Still to prove |
|---|---|---|
| Compilation | [The recipe entry](../../packages/core/src/compiler/index.ts) provides list, form, report, dashboard, settings, tree and wizard compilers. Auth, shell and landing are separate presets under [ADR-0010](../adr/0010-presentation-presets-are-recipes.md). | A versioned site description can compose pages and bind approved queries without adding an eighth `PageRecipe` or changing the Java generator contract. |
| Validation | [DocumentSchema](../../packages/core/src/schemas/document.ts), [semantic validation](../../packages/core/src/validate/validateSemantic.ts) and the [spec](../../spec/README.md) cover individual documents. [Recipe dependency tests](../../packages/core/src/compiler/__tests__/reactFree.test.ts) constrain imports. | Validate a whole site, then every generated document and host binding. Prove edge execution using a packed release. Preserve the dependency-free recipes entry. |
| Authoring | [Editor](../../packages/core/src/editor/Editor.tsx) accepts `initialDocument` and optional preview handlers. The [public entry](../../packages/core/src/index.ts) exports editor types, documents and registry APIs. | Controlled editing, revision conflicts, host-provided capabilities, public `NodeSchema` and typed editor descriptors need a reviewed public interface. |
| Reuse | A [form with child tables](../../packages/core/src/compiler/form.ts) can produce a `DataTable`. The registry includes drawers and dialogs. [Parameterized components and variants](../adr/0029-a-component-takes-parameters.md) already support composition. | Editing typed lines and opening nested records with a return value need separate tests. A table or drawer alone does not establish either workflow. |

The runtime owns document semantics, schema exports, recipes, presets, reusable components and the public editor seam. Kerangka owns model validation, permissions, projections and commands. Kerangka Studio composes and saves source-aware drafts. A deploying host verifies identity, selects the live release, enforces access, resolves data, manages caches and handles effects. No second studio, model parser or per-application widget registry is needed.

## Work order

The U-R labels identify planning items. UX labels retain the meanings and proposed order of [ADR-0012](../adr/0012-host-integration-for-generated-modules-and-exported-apps.md). K labels refer to the companion Kerangka plan in `docs/host-integration-plan.md`. They are independent of persisted document versions.

### First route

| Work | Start when | Maintainer and review proof |
|---|---|---|
| U-R01 | A pinned package is available | Release and runtime maintainers check the lockfile, shipped exports, style entry, runtime version and registry fingerprint. Compile the seven recipes and separate presets from the tarball. Run document and semantic validation in the target runtime. Record browser, native and existing consumer results separately. |
| U-R02a | The host agrees on one audience, binding and command | Compiler and host maintainers propose a single public form route. Use the [site rules](#site-composition) and fail closed for an unknown version, section, command or binding. Keep public submission out of preview. Verify that no protected field is present in the resulting document. |

These reviews can begin together. For integration, first show the edge compile evidence from UX-01. Then review the capability vocabulary and profile rules in UX-04. A single form in a preview can prove rendering while a write remains disabled. A first release needs an authorized command, a safe receipt and the host's retry and recovery proof. Compare with Kerangka K04 and K05.

### Sites and the authoring host

After the first integration, review the following independently unless a dependency is listed. Each row specifies its minimum usable result. Keep further extensions behind their own evidence.

| Work | Requires | Maintainer and review proof |
|---|---|---|
| U-R02 | U-R02a | Compiler and Kerangka projector maintainers validate multiple public, sign-in and private routes. Test navigation, authenticated return paths, conflicting paths and a restricted query. Supply the site interface to Studio K11b. |
| U-R03 | A public document and release fixture | Presentation and host maintainers expose typed title, description, canonical URL, robots, social preview and structured data. Verify static and server-rendered output and cache isolation. Domain ownership and certificate activation remain host tests. |
| U-R04a | A declared target capability and host fixture | Registry maintainers assess proposed `FileUpload`, `RichText` and `CalendarView` or `Schedule` controls against existing components first. Document Android and Flutter coverage or a safe fallback. Exercise quarantine, revoked downloads, invalid content and timezone changes. Real uploads need Kerangka K06 and an authorized host. |
| U-R05 | U-R02 | Catalog maintainers deliver reusable landing, product and business portal presets through the [catalog](../../packages/templates/src/catalog/gallery/gallery.json). Validate both Indonesian and English at build time. Load the packed `uidl-runtime/catalog/*.json` entries in Studio without copying templates. Add store and membership examples only with their controls. |
| U-R07a | A stable source revision fixture | Editor maintainers review a public `NodeSchema` export and supply controlled editing, revision notifications, registry and capability inputs to K11b. Verify host rejection, reload and a preview with no active effects. Preserve the current uncontrolled path. |

### Optional capabilities

| Work | Requires | Maintainer and review proof |
|---|---|---|
| U-R04b | U-R07a for Studio integration | Compose conversation and citation views independently of the mission package. A public answer shows only released facts. Private status is queried under an active session. Timeline, review diff and research or experiment comparison consume scoped evidence after K12. Compare manual and assisted review without activating either by default. |
| U-R04c | U-R02 | Review basket and checkout, moderated threads and registered canvas regions separately. Prefer forms, lists, components and variants. Test duplicate submits, expired access and content withdrawal. Membership can use restricted pages without a forum. Commerce and community ship independently. |
| U-R06 | Declared field and validation metadata | The [current `validate` action](../adr/0010-presentation-presets-are-recipes.md) emits an event. Form maintainers propose accessible hints from approved constraints. Show server field errors even if client validation passed. Preserve an existing draft and focus the relevant field. Client checks are optional guidance. Keep business rules in the model. |
| U-R07b | U-R07a | Editor maintainers extend round-trip coverage for descriptors and presentation presets. Studio K11c consumes them after K11b. Unsupported sources retain their original representation. |

**How this relates to UX-01 through UX-08.** Keep conformance (UX-08) alongside every item. An editable child table (UX-02) and a record drawer stack (UX-03) require the UX-04 vocabulary. Test keyboard reordering, row-specific errors, totals from authoritative bindings, maximum nesting, cancellation and focus restoration. The dense preset (UX-06) reuses presentation metadata. The standalone shell (UX-05) and stored-document migration (UX-07) remain separate proposals. A hosted router can consume validated pages without shipping `uidl-runtime/host` or promising standalone export. The draft Kerangka KX-07 export depends on the shell and typed import.

## Site composition

1. **Resolve a release.** Propose one versioned Site/Portal Manifest outside the individual document. Associate a site identifier, workspace binding, generation, default locale, ordered routes, audience conditions, layouts and host capabilities. The host supplies the trusted site and application mapping. Check the manifest version and references on save and publication. Reject an unknown version or a request for an unknown or withdrawn generation.
2. **Check each route.** Resolve public pages, authentication, forms, detail and private views using the existing [navigation semantics](../../spec/semantics/navigation.md). Detect duplicate or ambiguous normalized paths, unsafe redirects and missing references before activation. Keep redirects within approved destinations. Do not expose a protected route through a public alias.
3. **Compose registered sections.** Combine `compileLandingPage`, `compileAuthPage`, `wrapInShell`, page recipes and approved CMS fields. Use an authorized detail projection where needed. Reject unknown section kinds, raw HTML, scripts and arbitrary remote code. Validate authors' inputs and generated inputs identically.
4. **Bind data and actions.** Accept only host-authorized views, queries, fields and declared operations. Intersect requested commands with trusted `hostCapabilities.commands`. Reject unknown commands on save and publication. A document cannot enlarge that set. Check [queries](../../spec/semantics/queries.md), [mutations](../../spec/semantics/mutations.md) and [actions](../../spec/semantics/actions.md) separately. The host rechecks authority on every request. Never embed a credential, unrestricted endpoint or executable rule in a document.
5. **Project before rendering.** Visibility may narrow what a user sees. The server must remove forbidden rows, values, labels, counts, action descriptors and link targets before serialization. Treat `guest` as a proposed display label for a verified anonymous scope. Resolve membership, party, role, tier and permissions on the host.
6. **Publish one site at a time.** Compare current and proposed generation, source revisions, assets, theme, translations and binding versions. Recheck older drafts on regeneration and retain compatible local edits. Validate, activate and withdraw each site independently. Restoring a previous layout creates a newly checked generation. It never restores old privileges or transactional data.

### Rendering and cache checks

| Context | Allowed output | Rejection to demonstrate |
|---|---|---|
| Anonymous catalog | Identical released content with a public price or a request link. Cache only a validated public representation, keyed by host, site, generation, locale, normalized route, approved public parameters and content revision. | No contract price, cost, draft content, detailed stock or private data in HTML, hydration, structured data, sitemaps, preview cards or search. Confirm withdrawal also invalidates old links and cached content. |
| Sign-in, form or preview | Use `Cache-Control: no-store`. A public form can call only its explicitly approved submission command. Preview uses sanitized or synthetic data with live effects disabled. | A preview cannot submit, mutate, publish, call arbitrary APIs or use author credentials. A stale form cannot submit against a replacement release. |
| Signed-in or gated page | The host selects one account and party, plus a subtenant when required. Use `no-store` for authenticated, paid, personal and private routes. | On logout, role removal or tenant switch, discard old results, pending responses, subscriptions, downloads and route state. A past response cannot repopulate the new view. |

The proposed UX-04 envelope describes a stored document and capability profile. The site manifest describes pages and routes. Keep the two lifecycles separate. The public request flow needs an explicitly reviewed allowlist, including what the anonymous profile may submit. Enforce read and preview restrictions even when an enclosing host has broader handlers. Rendering a password field never establishes a session.

### Independent product choices

| Host use | Reuse first | Keep separate |
|---|---|---|
| Public catalog and campaigns | Landing preset, public list and detail, an optional request form and per-site metadata | Contract price, customer sessions, checkout and assistance |
| Business portal and manufacturing | Shell, list, form, report, dashboard and authorized action inputs over the same records | Editable lines, nested lookup and workflow commands each require their own proof |
| Store, membership or community | Product variants and order status, restricted content by tier, or a moderated discussion | Test order retry, membership expiry and moderation independently. Enabling one grants no access to the others. |
| Subscription application | A shared layout with a host-selected tenant, plan and permitted actions | Isolate drafts and subscriptions on tenant change. A plan label cannot grant access. |
| Finance and operations | Read-only summaries, invoice status and server-calculated amounts | Never infer a completed posting or payment from a click, draft, notification or model answer. |

Use [factoryAbc](../../packages/templates/src/console/companies/factoryAbc.ts) and [Meridian](../../packages/templates/src/console/doctypes/meridianDoctypes.ts) as presentation fixtures for K10. Compare a projected sales order and journal entry against a scoped model result. Hiding a column cannot be the only protection for its underlying value.

**Optional review tools.** First render the authorized answer and its sources. With K12 available, compare a proposed offer with the approved version, show campaign recipients within scope, flag contradictory research and compare experiment measurements. Use the same evidence and decision views in manual mode. Show which inputs changed after approval. Withhold the action when the host reports a revoked mandate or a stale revision. Never reconstruct a missing citation from conversation history.

## Studio integration

- **One owner of the draft.** Start from the public [editor props](../../packages/core/src/editor/Editor.tsx). Retain `initialDocument`. Propose an externally controlled document, revision, change notification and injectable registry and capabilities. Define a single mode for each instance. Studio validates changes against the latest source revision and can reject or rebase them.
- **Revisions survive conflict.** Open two copies, save one and submit a stale change from the other. Preserve unsaved edits, show the conflict and allow an explicit reload or comparison. Exercise undo, redo, switching pages and restoring focus. Changing canvas positions must not change the authored source revision.
- **Typed properties.** Use the proposed `NodeSchema` export from U-R07a. Review U-R07b serializable descriptors for document fields, node properties, styles, slots, responsive rules, visibility, bindings, events, repeats and theme presets. Derive metadata from the [schema](../../packages/core/src/schemas/document.ts) and [registry](../../packages/core/src/registry/registry.ts). Never transfer executable components or import the private editor store from a consumer.
- **Safe preview.** Compare the same draft as a visitor, a buyer and a finance user at narrow and wide widths. A preview uses the intersection of the author's rights and the simulated audience's rights. The host isolates rendering and disables live command, mutation, API and external navigation effects. Revalidate generated documents and business bindings before publication.
- **New controls.** Try composition first. If a gap remains, require an owner-maintained manifest, schema, accessibility behavior, event payload, validation failure, conformance fixture and declared target support. Never turn an unsupported control into a broader operation. Use a documented safe fallback or withhold the feature.

## Shared acceptance cases

The companion [Kerangka RFC](https://github.com/hi-donwi/Kerangka/blob/bb6c855/rfcs/20261016-host-embedding-and-application-export.md) covers the model side. Pair each observation with the case of the same name in Kerangka's integration plan. Exercise both language variants, keyboard navigation, screen reader names, touch and layouts from 320 to 1440 pixels. Capture only synthetic, authorized output.

| Case | UI observation |
|---|---|
| Public request | Submit one form twice, then let two reviewers act from the same revision. Show one receipt and one final result. The receipt reveals no private values. A stale reviewer retains their draft without silently overwriting the decision. |
| Two sites | Release a product page and a campaign with different themes over the same item. Withdraw the campaign while a private order is open. The product page and the order still work. Newly added cost fields remain absent. |
| Party switch | A buyer can reorder and finance can open an invoice when authorized. A different party sees neither the first party's price nor a hint of its orders in menus, counts, drafts or results. |
| Concurrent drafts | A second editor detects a conflict, preserves a local change and reloads by explicit choice. Preview has no live effects. Layout changes leave source history intact. |
| Inventory race | Two sessions request the last unit. Only one sees confirmed allocation. Show partial fulfillment and pending reconciliation accurately. A retry cannot imply a second shipment or duplicate invoice. |
| Package upgrade | Regenerate after a compatible field addition and keep local labels. Block conflicting type or permission changes. Reject unknown capabilities before rendering and offer an authorized recovery path. |
| Tenant change | Two tenants use the same local record number. Switching cancels old results, suggestions, links and subscriptions. Membership expiry or moderation revocation also closes restricted content. |
| Assistance disabled | Complete ordinary workflows with no assistant or model calls. Enable public answers, private order lookups and internal review separately. Check evidence visibility, revoked citations, pending states and human approval. |

## Release evidence

1. **Version compatibility.** Record the package release, `UIDL_RUNTIME_VERSION`, document spec, registry fingerprint, site manifest version, editor capabilities and consuming projector version. The [version test](../../packages/core/src/__tests__/version.test.ts) checks package and runtime equality. The [document version rules](../../spec/versioning.md) remain separate. Exercise the supported old and new pair with a pinned tarball and its digest.
2. **Target support.** Use the [conformance matrix](../conformance-matrix.md) for TypeScript, Android, Flutter, Rust and the Java generator where applicable. Record what each fixture proves about validation, resolved nodes, interactions and host requests. Distinguish those from visual support. Preserve [shared rendering semantics](../adr/0027-every-runtime-shows-the-same-nodes.md) and declared limits.
3. **Verification for future code changes.** Run `pnpm run typecheck`, `pnpm test`, `pnpm run build` and the relevant browser, native and generator checks. Inspect generated schemas and the published catalog for drift. Run the packed entry in the intended Worker profile. Compare imports of the recipe entry with the full validation path. Report required dependencies and compatibility flags for each. Reject a validation path that silently skips semantic checks on the target.
4. **Joint release.** Review schema, profile, error and editor changes with runtime, Kerangka and host maintainers. Test previous consumers, denied paths and recovery before pinning. Keep RFC 9457 details and field paths from the host, preserve drafts on version conflicts and never invent a parallel error catalog. Record untested targets explicitly and restore only a still-authorized release when rolling back.
