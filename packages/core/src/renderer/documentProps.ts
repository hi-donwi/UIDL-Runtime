/**
 * Which of a node's props reach its widget.
 *
 * A node's props are data. Markup and the names the renderer keeps for itself are never data,
 * and a handler comes from the node's `events`, so none of these reach any widget. The
 * runtime's own widgets also pass the props they do not read on to an HTML element, so for
 * them the attributes that change what that element does are held back as well. A host's
 * widget decides for itself what it forwards.
 *
 * The rule loads no component, so the validator applies it to a document that is not being
 * rendered. `propReceiver.ts` tells the renderer which widget it is handing props to.
 */

/** Whether the node holds the value itself or a binding or expression produced it. */
export type PropOrigin = "literal" | "resolved";

/**
 * The widget that receives the props: one of the host, or one of the runtime's own. `Form` is
 * told apart from the others because its element submits to an `action`.
 */
export type PropReceiver = "host" | "builtIn" | "builtInForm";

const RENDERER_OWNED = new Set(["ref", "key", "__proto__"]);

/**
 * Attributes that redirect a form submission or make a control operate another element of
 * the page, and `is`, which makes React 18 write every other prop as a raw attribute,
 * inline event handlers included. In lower case: React writes an attribute it does not know
 * as it is given, and HTML reads attribute names without regard to case.
 */
const ACTING_ATTRIBUTES = new Set([
  "is",
  "form",
  "formaction",
  "formenctype",
  "formmethod",
  "formnovalidate",
  "formtarget",
  "popovertarget",
  "popovertargetaction",
  "commandfor",
  "command",
]);

const HANDLER_REASON = "a handler comes from the node's events";

/** Why the prop `name` must not reach `receiver`, or `undefined` when it may. */
export function refusedPropReason(name: string, value: unknown, origin: PropOrigin, receiver: PropReceiver): string | undefined {
  if (name === "dangerouslySetInnerHTML") return "a document supplies data, not markup";
  if (RENDERER_OWNED.has(name)) return "the renderer owns that name";

  const isFunction = typeof value === "function";
  if (receiver === "host") {
    // A host's widget may use such a name for data. Only a function that the document chose
    // through a binding would turn it into a handler.
    return /^on[A-Z]/.test(name) && isFunction && origin === "resolved" ? HANDLER_REASON : undefined;
  }

  // No built-in widget reads a prop that starts with `on`, so only a function that the host
  // wrote into the node itself can be meant.
  if (/^on/i.test(name) && !(isFunction && origin === "literal")) return HANDLER_REASON;

  const attribute = name.toLowerCase();
  // `Chart` reads `action` as its own prop; only a form submits to one.
  if (ACTING_ATTRIBUTES.has(attribute) || (attribute === "action" && receiver === "builtInForm")) {
    return "it would make the element act on the page outside the document";
  }
  return undefined;
}
