import { isBindPath } from "../state/bindings";
import { findPrototypeKey } from "../state/createDocumentState";
import { hasOwn } from "../utils/hasOwn";
import { MAX_EXPR_DEPTH, type AggExpr, type BinaryOp } from "./evaluate";

/**
 * Something in an expression that the grammar does not define. `at` says where, relative to
 * the expression: `""` for the expression itself, `.left`, `.and[1]`.
 */
export type ExpressionProblem =
  /** A node that is none of the shapes of `spec/semantics/expressions.md`. */
  | { kind: "shape"; at: string; message: string }
  /** A `path`, or the `over` of an aggregate, that names no render scope. It resolves to `undefined`. */
  | { kind: "scope"; at: string; bindingPath: string }
  /**
   * A `path`, or the `over` of an aggregate, through `__proto__`, `constructor` or `prototype`.
   * No path resolves such a segment (ADR-0013), so it reads `undefined` whatever the model holds.
   */
  | { kind: "reserved"; at: string; bindingPath: string; segment: string };

// Records, so that the compiler reports an operator or a reducer that the evaluator gains and
// this check does not.
const BINARY_OPS: Record<BinaryOp, true> = {
  eq: true,
  neq: true,
  gt: true,
  gte: true,
  lt: true,
  lte: true,
  and: true,
  or: true,
  add: true,
  subtract: true,
  multiply: true,
  divide: true,
  contains: true,
  startsWith: true,
  coalesce: true,
};

/** The legacy keyed shapes in the order the evaluator looks for them. `not` takes one expression, the others a list. */
const LEGACY_SHAPES: ReadonlyArray<readonly [key: string, operands: number | "one"]> = [
  ["==", 2],
  ["!=", 2],
  ["and", 2],
  ["or", 2],
  ["not", "one"],
  ["if", 3],
  ["??", 2],
];

const REDUCERS: Record<AggExpr["agg"], true> = { sum: true, count: true, avg: true };

/**
 * Finds what the expression grammar (`spec/semantics/expressions.md`) does not define in `expr`.
 *
 * `evaluate` is total: a node it does not know resolves to `undefined`, so does an operand
 * that is missing, and an operand too many is not read. A condition that is written the wrong
 * way is therefore never met, or met at the wrong time, and nobody is told. This is the
 * telling. It follows the evaluator shape by shape, in the same order, and like the evaluator
 * it reads the value of a `literal` as data.
 */
export function checkExpression(expr: unknown): ExpressionProblem[] {
  const problems: ExpressionProblem[] = [];
  visit(expr, "", 0, problems);
  return problems;
}

function visit(expr: unknown, at: string, depth: number, problems: ExpressionProblem[]): void {
  if (depth > MAX_EXPR_DEPTH) {
    problems.push(shape(at, `The expression is nested deeper than ${MAX_EXPR_DEPTH} levels, so all of it evaluates to undefined.`));
    return;
  }
  // A plain value evaluates to itself.
  if (expr === null || typeof expr !== "object") return;
  if (Array.isArray(expr)) {
    problems.push(shape(at, 'A list is not an expression. Write a list value as {"literal": [...]}.'));
    return;
  }

  const node = expr as Record<string, unknown>;
  const keys = Object.keys(node);

  if (hasOwn(node, "literal")) return;
  // The scope of a `$bind` is checked wherever one occurs, not only inside an expression.
  if (hasOwn(node, "$bind") && typeof node.$bind === "string" && keys.length === 1) return;
  if (hasOwn(node, "$expr") && keys.length === 1) {
    visit(node.$expr, `${at}.$expr`, depth + 1, problems);
    return;
  }
  if (hasOwn(node, "path") && typeof node.path === "string") {
    checkBindingPath(node.path, `${at}.path`, problems);
    return;
  }
  if (hasOwn(node, "agg") && hasOwn(node, "over")) {
    checkAggregate(node, at, problems);
    return;
  }
  if (hasOwn(node, "op")) {
    checkOp(node, at, depth, problems);
    return;
  }
  for (const [key, operands] of LEGACY_SHAPES) {
    if (!hasOwn(node, key)) continue;
    if (operands === "one") visit(node[key], `${at}.${key}`, depth + 1, problems);
    else checkOperandList(key, node[key], operands, at, depth, problems);
    return;
  }

  problems.push(shape(at, describeUnknownNode(node, keys)));
}

function shape(at: string, message: string): ExpressionProblem {
  return { kind: "shape", at, message };
}

function checkBindingPath(bindingPath: string, at: string, problems: ExpressionProblem[]): void {
  if (!isBindPath(bindingPath)) {
    problems.push({ kind: "scope", at, bindingPath });
    return;
  }
  const segment = findPrototypeKey(bindingPath);
  if (segment !== undefined) problems.push({ kind: "reserved", at, bindingPath, segment });
}

function checkAggregate(node: Record<string, unknown>, at: string, problems: ExpressionProblem[]): void {
  const reducer = node.agg;
  if (typeof reducer !== "string" || !hasOwn(REDUCERS, reducer)) {
    problems.push(shape(at, `The aggregate ${JSON.stringify(reducer)} is not one of sum, count and avg.`));
    return;
  }
  if (typeof node.over !== "string") {
    problems.push(shape(at, 'An aggregate\'s "over" must hold the binding path of a collection.'));
    return;
  }
  checkBindingPath(node.over, `${at}.over`, problems);
  if (reducer !== "count" && (typeof node.field !== "string" || node.field === "")) {
    problems.push(shape(at, `The aggregate "${reducer}" needs a "field" to read from each row. Without one it is always 0.`));
  }
}

function checkOp(node: Record<string, unknown>, at: string, depth: number, problems: ExpressionProblem[]): void {
  const operands = operandKeys(node.op);
  if (!operands) {
    problems.push(shape(at, `The op ${JSON.stringify(node.op)} is not part of the grammar.`));
    return;
  }
  for (const key of operands) {
    if (!hasOwn(node, key)) {
      problems.push(shape(at, `The op "${String(node.op)}" is missing "${key}".`));
      continue;
    }
    visit(node[key], `${at}.${key}`, depth + 1, problems);
  }
}

/** The keys that hold the operands of a canonical op, or `undefined` for an op the grammar does not have. */
function operandKeys(op: unknown): readonly string[] | undefined {
  if (op === "not") return ["v"];
  if (op === "if") return ["test", "then", "else"];
  if (typeof op === "string" && hasOwn(BINARY_OPS, op)) return ["left", "right"];
  return undefined;
}

function checkOperandList(
  key: string,
  operands: unknown,
  count: number,
  at: string,
  depth: number,
  problems: ExpressionProblem[],
): void {
  if (!Array.isArray(operands)) {
    problems.push(shape(at, `"${key}" takes a list of ${count} operands, but it holds ${describeValue(operands)}.`));
    return;
  }
  if (operands.length !== count) {
    const nest = (key === "and" || key === "or") && operands.length > count ? ` Nest them: {"${key}": [{"${key}": [a, b]}, c]}.` : "";
    problems.push(shape(at, `"${key}" takes a list of ${count} operands, but it holds ${operands.length}.${nest}`));
  }
  operands.forEach((operand, index) => visit(operand, `${at}.${key}[${index}]`, depth + 1, problems));
}

function describeValue(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "object") return "an object";
  return `a ${typeof value}`;
}

function describeUnknownNode(node: Record<string, unknown>, keys: string[]): string {
  if (keys.length === 0) return "An empty object is not an expression.";
  if (hasOwn(node, "$bind")) return '"$bind" must hold a string and be the only key of its node.';
  if (hasOwn(node, "$expr")) return '"$expr" must be the only key of its node.';
  if (hasOwn(node, "path")) return '"path" must hold a string.';
  if (hasOwn(node, "agg")) return 'An aggregate needs "over", the binding path of the collection.';

  const found = keys.map((key) => `"${key}"`).join(", ");
  return `An object with the ${keys.length === 1 ? "key" : "keys"} ${found} is not an expression the grammar knows.`;
}
