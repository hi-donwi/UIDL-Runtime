/**
 * Which style of a node does nothing, for tests of shipped documents. The JSON schema accepts
 * any `style`, and the renderer leaves out what it does not understand without a word: a field
 * StyleIntent does not have, a value its field does not take, a class the shipped stylesheet
 * does not have. CSS that StyleIntent has no field or value for goes in `props.style`, which
 * the renderer sets on the element as it is.
 */
import { StyleIntentSchema } from "../schemas/theme";
import { createThemeEngine } from "../theme/engine";
import { defaultLightTheme } from "../theme/presets";
import type { UIDLNode } from "../types";
import type { StyleIntent } from "../types/theme";

const STYLE_FIELDS = new Set(Object.keys(StyleIntentSchema.shape));
const engine = createThemeEngine(defaultLightTheme);

/** A value by itself, or each entry of a responsive one such as `{ base, md }`. */
function entriesOf(value: unknown): Array<[string | undefined, unknown]> {
  return value !== null && typeof value === "object" ? Object.entries(value) : [[undefined, value]];
}

function unappliedFields(node: UIDLNode): string[] {
  const found: string[] = [];
  for (const [field, value] of Object.entries(node.style ?? {})) {
    if (!STYLE_FIELDS.has(field)) {
      found.push(`${node.id}: style has no field "${field}"`);
      continue;
    }
    for (const [breakpoint, entry] of entriesOf(value)) {
      const alone = { [field]: breakpoint ? { [breakpoint]: entry } : entry } as StyleIntent;
      const name = breakpoint ? `style.${field}.${breakpoint}` : `style.${field}`;
      if (!engine.resolveStyleIntent(alone) && Object.keys(engine.resolveInlineStyle(alone)).length === 0) {
        found.push(`${node.id}: ${name} does nothing with ${JSON.stringify(entry)}`);
      } else if (typeof entry === "string" && /^\{.*\}$/.test(entry) && engine.resolveToken(entry.slice(1, -1)) === undefined) {
        found.push(`${node.id}: ${name} names no token of the theme: ${entry}`);
      }
    }
  }
  return found;
}

/**
 * What does nothing in the style of these nodes and of everything inside them. The classes a
 * node's `style` and `className` come to are held to `shippedClasses`, those of the stylesheet
 * the package ships.
 */
export function unappliedStyle(roots: UIDLNode[], shippedClasses: ReadonlySet<string>): string[] {
  const found: string[] = [];
  const visit = (node: UIDLNode) => {
    found.push(...unappliedFields(node));
    const classes = [engine.resolveStyleIntent((node.style ?? {}) as StyleIntent), node.props?.className]
      .filter((value): value is string => typeof value === "string")
      .flatMap((value) => value.split(/\s+/))
      .filter(Boolean);
    for (const name of classes) {
      if (!shippedClasses.has(name)) found.push(`${node.id}: the stylesheet has no class "${name}"`);
    }
    node.children?.forEach(visit);
    for (const slotNodes of Object.values(node.slots ?? {})) slotNodes.forEach(visit);
  };
  roots.forEach(visit);
  return found;
}
