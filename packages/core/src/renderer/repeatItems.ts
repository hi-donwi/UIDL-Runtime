import type { UIDLNode } from "../types";

/** The node an item of a `repeat` renders: the repeating node, without its repeat, given the item. */
export function repeatItemNode(template: UIDLNode, itemName: string, item: unknown, index: number): UIDLNode {
  return {
    ...template,
    id: `${template.id}-repeat-${index}`,
    repeat: undefined,
    props: {
      ...template.props,
      [itemName]: item,
    },
  };
}

/** The `local` scope of an item of a `repeat`: the item under its name, and its index. */
export function repeatItemLocal(
  local: Record<string, unknown> | undefined,
  itemName: string,
  item: unknown,
  index: number,
): Record<string, unknown> {
  return { ...local, [itemName]: item, index };
}
