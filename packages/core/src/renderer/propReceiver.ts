import { Form } from "../components/primitives";
import { defaultWidgets } from "../registry/defaults";
import type { PropReceiver } from "./documentProps";

const builtInComponents = new Set<unknown>(defaultWidgets.map((widget) => widget.component));

/**
 * What the rule for props has to know about the component that is about to receive them.
 * The runtime's own widgets pass the props they do not read on to an HTML element; a widget
 * of the host decides for itself what it forwards.
 */
export function propReceiverOf(component: unknown): PropReceiver {
  if (component === Form) return "builtInForm";
  return builtInComponents.has(component) ? "builtIn" : "host";
}
