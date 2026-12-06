/**
 * Which props of a node its widget does not take, for tests of shipped documents. The JSON
 * schema accepts any prop, and the renderer hands every one to the widget, which leaves out
 * what it does not read without a word. What a widget reads is what the registry declares
 * for it (`propDescriptors`).
 */
import { defaultRegistry } from "../registry/registry";
import type { UIDLNode } from "../types";

/**
 * Left out of the check: `className` and `style`, which the renderer reads for every widget
 * (see `RenderNode`), and the `aria-`, `data-` and `role` attributes, which are meant for the
 * element and not for the widget.
 */
const NOT_CHECKED = /^(className|style|role)$|^(aria|data)-/;

/**
 * The props of these nodes, and of everything inside them, that their widget does not
 * declare. A type the default registry does not hold is not checked.
 */
export function undeclaredProps(roots: UIDLNode[]): string[] {
  const found: string[] = [];
  const visit = (node: UIDLNode) => {
    const declared = defaultRegistry.get(node.type)?.propDescriptors;
    if (declared) {
      const names = new Set(declared.map((descriptor) => descriptor.name));
      for (const key of Object.keys(node.props ?? {})) {
        if (!names.has(key) && !NOT_CHECKED.test(key)) found.push(`${node.id}: ${node.type} declares no prop "${key}"`);
      }
    }
    node.children?.forEach(visit);
    for (const slotNodes of Object.values(node.slots ?? {})) slotNodes.forEach(visit);
  };
  roots.forEach(visit);
  return found;
}
