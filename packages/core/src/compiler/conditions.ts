/**
 * Conditions a recipe writes into a document, in the grammar of
 * `spec/semantics/expressions.md`. No imports: `uidl-runtime/recipes` needs nothing at run time.
 */

/** A condition node, as `visibility.condition` or an `if` action takes it. */
export type Condition = Record<string, unknown>;

/**
 * A condition that holds when the value at the binding `path` is one of `values`.
 *
 * `or` takes exactly two operands and every runtime reads only those two, so more than two
 * values nest to the left: `(a or b) or c`. With no value the condition never holds.
 */
export function isOneOf(path: string, values: readonly unknown[]): Condition {
  const [first, ...rest] = values.map((value): Condition => ({ "==": [{ path }, { literal: value }] }));
  if (first === undefined) return { literal: false };
  return rest.reduce<Condition>((either, next) => ({ or: [either, next] }), first);
}
