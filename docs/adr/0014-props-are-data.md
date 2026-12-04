# ADR-0014: Props are data, and the renderer holds back what is not

* **Status:** Proposed (2026-12-03)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

A document is data that arrives from outside the host. `events.md` already says that events fire actions, never code. A node's `props` had no such rule. The reference renderer resolved the bindings in `props` and handed every key to the widget, and the runtime's own widgets pass the props they do not read on to an HTML element. Up to 0.1.18 that gave a document five ways out of its data:

1. **Markup.** `dangerouslySetInnerHTML` on a `Text` injected raw HTML into the host page. On 34 other widgets it made React throw during render.
2. **Inline handlers under React 18.** An `is` prop makes React 18 treat an element as a custom element and write every prop it does not know as a raw attribute. `{"is": "x", "onmouseover": "..."}` on any widget produced an inline event handler. React 19 dropped that behaviour, and the peer range admits both.
3. **Host functions as handlers.** A binding in `props` can resolve to a function the host keeps in `session`. Under a name such as `onClick` the renderer attached it, so a document could have the host's own functions called.
4. **Controls that act on the host page.** `form` and `formAction` on a `Button` make it submit a form of the host page to a URL the document chose. `popoverTarget` and `commandFor` make it open or close the host's popovers and dialogs. `action` on a `Form` names where the fields are sent when the form is submitted before the page hydrates.
5. **Names the renderer owns.** A string `ref` threw while React 19 committed, `key` changed the identity of the element, and a `__proto__` key (an ordinary key in parsed JSON) replaced the prototype of the props object.

## Decision

1. **Props are data.** A handler reaches a widget only through the node's `events` (`events.md`, rule 6).
2. **No widget receives `dangerouslySetInnerHTML`, `ref`, `key` or `__proto__` from a node**, whether the widget is the runtime's, registered by the host, or a `custom` component.
3. **No widget receives, under a handler name (`on` followed by an upper-case letter), a function that a binding or an expression resolved to.** A function that host code wrote into the node itself is passed on: JSON cannot carry one, so it never comes from a document.
4. **The runtime's own widgets also do not receive:**
   - a prop whose name starts with `on`, unless it is a function written into the node;
   - `is`;
   - `form`, `formAction`, `formEncType`, `formMethod`, `formNoValidate`, `formTarget`;
   - `popoverTarget`, `popoverTargetAction`, `commandFor`, `command`;
   - `action` on `Form`.

   Names are compared without regard to case, because React writes an attribute it does not know as it is given and HTML ignores the case of attribute names.
5. **A host's widget receives every other prop unchanged.** The runtime cannot know what a host component forwards to the DOM, and names such as `form`, `action`, `command` or `onLabel` are ordinary data props there.
6. **In development the renderer warns** with the node id, the node type and the prop it held back.

## Alternatives

| Alternative | Why not |
|---|---|
| Pass only the props a widget's manifest declares | The stricter rule and the right end state. Today `propDescriptors` is optional and incomplete: `Container` reads `container`, `maxWidth`, `padding` and `centered` and declares none of them. An allow-list would drop props that working documents use. It needs complete manifests and a check that keeps them complete first |
| Filter inside each widget, where it spreads its props | Also covers a host that renders a widget directly, but the rule then lives in 34 places and the next widget has to remember it. Every prop of a document enters at one place |
| Apply the attribute rules to host widgets as well | `form`, `action`, `command` and `onLabel` are plausible data props of a host's widget; dropping them would break hosts without closing anything the runtime controls |
| Drop every function a binding resolves to | A host may expose a function in `session` on purpose, as a formatter for its own widget. Only a handler name turns a bound function into something the page calls on its own |
| Sanitise `dangerouslySetInnerHTML` instead of dropping it | The runtime would have to ship and maintain an HTML sanitiser. A host that wants rich text registers a widget that sanitises what it renders |
| Hold back `style`, `className` and `id` too | They are how a document lays itself out and labels itself for assistive technology. Restricting them is a separate decision with its own cost |

## Consequences

- A document can no longer inject markup, attach or invoke a handler outside `events`, or point a control at an element of the host page through these attributes.
- `dangerouslySetInnerHTML`, `ref` and `key` in `props` had an effect before and have none now. A host that rendered trusted HTML through `Text` needs a widget of its own for it.
- The rule about handlers is renderer-neutral and stated in `spec/semantics/events.md`. The lists of names are specific to the web renderer and recorded in `spec/components/README.md`.
- The package smoke test mounts a document with `is` and a lower-case `on` prop under every supported React version. It is the only test that renders under React 18.
- **Not covered.** A document still controls its own `style` and `className`, so it can cover the page. It chooses element `id` and `name` values, which can shadow names that host scripts look up. It chooses which image URLs load. A host that renders documents it does not trust still needs containment: a content security policy and a bounded container or frame.
- The semantic validator reports a held-back prop when a document is validated, as `HELD_BACK_PROP`, by the rule the renderer holds it back with (`renderer/documentProps.ts`), so the two cannot drift apart. It reports what is held back whatever the prop resolves to. A function that a binding resolves to under a handler name, for a host's widget, is known only when the node is rendered, and the renderer alone reports it. The validator knows a widget by the type of the node, where the renderer knows its component: a host that registers its own widget for a built-in type names the type in the `hostWidgetTypes` option. The renderer keeps holding the props back: a document that is built in code may never be validated.
- Follow-up: complete the widget manifests so that the allow-list becomes possible.
