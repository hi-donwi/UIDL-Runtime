/**
 * Props that no widget reads, for tests of shipped documents. The JSON schema accepts any prop,
 * and a widget that is given a name it does not read shows nothing for it: a `Text` given `text`
 * in place of `value` is an empty paragraph.
 */
import { defaultRegistry } from "../registry/registry";
import type { UIDLNode } from "../types";

/** Props the renderer reads for every widget, whatever the widget declares. */
const RENDERER_PROPS = new Set(["className", "style"]);

/** The props, of these nodes and of everything inside them, that their widgets do not declare. */
export function unreadProps(roots: UIDLNode[]): string[] {
  const found: string[] = [];
  const visit = (node: UIDLNode) => {
    const widget = node.type === "custom" ? undefined : defaultRegistry.get(node.type);
    if (widget) {
      const declared = new Set((widget.propDescriptors ?? []).map((descriptor) => descriptor.name));
      for (const name of Object.keys(node.props ?? {})) {
        if (!declared.has(name) && !RENDERER_PROPS.has(name)) found.push(`${node.id}: ${node.type} does not read "${name}"`);
      }
    }
    node.children?.forEach(visit);
    for (const slotNodes of Object.values(node.slots ?? {})) slotNodes.forEach(visit);
  };
  roots.forEach(visit);
  return found;
}
