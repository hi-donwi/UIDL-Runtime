# Public editor contract and reusable page presets

This document describes APIs exported by `uidl-runtime` for external authoring studios and
hosts. Consumers should import from `uidl-runtime` or `uidl-runtime/recipes`; package source
paths are implementation details.

## Editor property descriptors

The main package exports `NODE_PROPERTY_DESCRIPTORS`, `DOCUMENT_PROPERTY_DESCRIPTORS`, and
`NODE_PROPERTY_SCHEMAS`. A studio can pair a descriptor with its runtime schema using the
descriptor key. `validateNodePropertyPatch` adds semantic and capability checks that schemas
alone do not perform, including command allowlists and safe binding paths.

```ts
import {
  DocumentSchema,
  NODE_PROPERTY_DESCRIPTORS,
  NODE_PROPERTY_SCHEMAS,
  validateNodePropertyPatch,
} from "uidl-runtime";

const descriptor = NODE_PROPERTY_DESCRIPTORS.find((item) => item.key === "events");
const document = DocumentSchema.parse(rawDocument);
if (descriptor) {
  const candidateEvents = document.root.events ?? {};
  const shape = NODE_PROPERTY_SCHEMAS[descriptor.key].safeParse(candidateEvents);
  const policy = validateNodePropertyPatch("events", candidateEvents, {
    capabilities: { commands: ["profile.save"] },
  });
  if (shape.success && policy.ok) DocumentSchema.parse(candidate);
}
```

The schemas cover `style`, `responsive`, `visibility`, `bindings`, `events`, and `repeat`.
They use the runtime's existing StyleIntent, visibility, repeat, and action schemas where
available. Schema success does not authorize data access or host commands. A host must still
provide a capability allowlist and enforce it when an action runs.

`node.responsive` is keyed by style field first and breakpoint second, the shape the renderer
reads: `{ "padding": { "base": "p-4", "md": "p-6" } }`. Fields are the `StyleIntent` keys except
`typography`; breakpoints are `base`, `sm`, `md`, `lg`, `xl` and `2xl`.

`Editor` emits `{ document, baseRevision }` in controlled mode. Hosts should treat this as a
compare-and-swap request and persist only when `isEditorRevisionCurrent(baseRevision,
currentRevision)` is true. A missing revision fails that check. A stale write must be rejected
by the host; `onRevisionConflict` reports the newer document so the authoring surface can
compare, reload, or explicitly rebase its draft. The runtime does not persist documents.

## Domain-neutral page presets

`uidl-runtime/recipes` exports `compileCheckoutPreset`, `compileMemberPreset`, and
`compileForumPreset`. These compose the existing `list`, `form`, and `dashboard` recipes and
registered widgets. They do not add a `PageRecipe` or a widget, and they do not calculate
prices, grant membership, moderate content, or persist records.

| Preset | Page composition | Host authority required |
|---|---|---|
| `compileCheckoutPreset` | Cart list plus checkout form | Allowlisted cart and form collections plus a checkout command |
| `compileMemberPreset` | Member overview, optional authorized content list, optional profile settings | Allowlisted collections; each supplied action and profile save command must be allowlisted |
| `compileForumPreset` | Thread list/form and comment list/form | Allowlisted thread/comment collections and create-thread/create-comment commands |

Every displayed label is supplied as `{ id, en }` or comes from a bilingual default. A preset
rejects an unknown host command before returning a document. The host still rechecks session,
tenant, membership, content state, moderation policy, idempotency, and the current source
revision for every request.

## Native target fallback

The focused regression suite checks generated documents against the React reference registry.
It does not prove a complete checkout, membership, or forum screen on Android or Flutter.
Those native runtimes keep their existing widget coverage. A host should render the composition
only when every required widget is supported on that target; otherwise show its established
native page or an explicit unavailable state. Do not substitute a partially rendered form for
an unsupported native workflow.
