import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { checkExpression } from "../checkExpression";

const schemaDir = resolve(import.meta.dirname, "../../../../../spec/schema");

/** `expression.schema.json` as `validate:spec` loads it: every schema of the spec, strict mode. */
function expressionValidator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, allowUnionTypes: true });
  for (const file of readdirSync(schemaDir).filter((name) => name.endsWith(".schema.json"))) {
    ajv.addSchema(JSON.parse(readFileSync(join(schemaDir, file), "utf8")));
  }
  const validate = ajv.getSchema("https://uidl.dev/schema/v1/expression.schema.json");
  if (!validate) throw new Error("expression.schema.json is not registered");
  return validate;
}

const BINARY_OPS = [
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "and",
  "or",
  "add",
  "subtract",
  "multiply",
  "divide",
  "contains",
  "startsWith",
  "coalesce",
];

/** Every shape of `spec/semantics/expressions.md`. */
const WELL_FORMED: unknown[] = [
  5,
  "text",
  true,
  null,
  { literal: 5 },
  { literal: null },
  { literal: [1, 2] },
  { literal: { x: 1 } },
  { $bind: "state.status" },
  { path: "session.permissions.admin" },
  { path: "state.constructorName" },
  { $bind: "data.prototypes" },
  { $expr: { literal: 1 } },
  { agg: "sum", over: "data.rows", field: "amount" },
  { agg: "avg", over: "state.lines", field: "qty" },
  { agg: "count", over: "data.rows" },
  ...BINARY_OPS.map((op) => ({ op, left: { $bind: "state.a" }, right: 1 })),
  { op: "not", v: { $bind: "state.done" } },
  { op: "if", test: true, then: "yes", else: "no" },
  { "==": [{ path: "state.a" }, 1] },
  { "!=": [{ path: "state.a" }, "x"] },
  { and: [true, { literal: false }] },
  { or: [false, true] },
  { not: { $bind: "state.done" } },
  { if: [{ $bind: "state.ok" }, "yes", "no"] },
  { "??": [{ $bind: "state.name" }, "anonymous"] },
  {
    and: [
      { op: "gt", left: { $bind: "state.count" }, right: 3 },
      { "!=": [{ path: "state.status" }, { op: "coalesce", left: { $bind: "route.status" }, right: "open" }] },
    ],
  },
];

/** What the grammar does not define, and the evaluator therefore reads as `undefined`. */
const MALFORMED: unknown[] = [
  [1, 2],
  {},
  { op: "lessThan", left: 1, right: 2 },
  { op: "lt", left: 1 },
  { op: "not", value: false },
  { op: "if", test: true, then: 1 },
  { "==": 5 },
  { "==": [1] },
  { and: [true, true, true] },
  { "<": [1, 2] },
  { agg: "max", over: "data.rows", field: "amount" },
  { agg: "sum", over: "data.rows" },
  { agg: "count", over: "rows" },
  { path: "rows.total" },
  { path: "state.__proto__.polluted" },
  { path: "session.prototype" },
  { agg: "count", over: "data.orders.constructor" },
  { agg: "sum", over: "state.__proto__", field: "amount" },
  { $bind: "state.a", extra: 1 },
  { $expr: { op: "nope" } },
  { "==": [{ path: "state.a" }, { op: "bad" }] },
];

/** A shape of the grammar with a key it does not use. The evaluator ignores the key; a strict consumer does not. */
const UNUSED_KEYS: unknown[] = [
  { literal: 1, note: "x" },
  { path: "state.a", note: "x" },
  { op: "eq", left: 1, right: 2, v: 3 },
];

/**
 * A `$bind` through a segment that ADR-0013 reserves. `checkExpression` leaves a `$bind` to the
 * validator of the document, which reports it as `RESERVED_PATH_SEGMENT` wherever it occurs.
 */
const RESERVED_BINDS: unknown[] = [
  { $bind: "state.__proto__" },
  { $bind: "local.row.constructor.name" },
  { $bind: "data.prototype" },
];

const named = (expressions: unknown[]) => expressions.map((expression) => [JSON.stringify(expression), expression] as const);

describe("expression.schema.json · the grammar of expressions.md", () => {
  const validate = expressionValidator();

  it.each(named(WELL_FORMED))("accepts %s, which the grammar defines", (_name, expression) => {
    expect(checkExpression(expression)).toEqual([]);
    expect(validate(expression), JSON.stringify(validate.errors)).toBe(true);
  });

  it.each(named(MALFORMED))("rejects %s, which the grammar does not define", (_name, expression) => {
    expect(checkExpression(expression)).not.toEqual([]);
    expect(validate(expression)).toBe(false);
  });

  it.each(named(UNUSED_KEYS))("rejects %s, a node with a key it does not use", (_name, expression) => {
    expect(validate(expression)).toBe(false);
  });

  it.each(named(RESERVED_BINDS))("rejects %s, a binding through a reserved segment", (_name, expression) => {
    expect(validate(expression)).toBe(false);
  });
});
