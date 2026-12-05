import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionInterpreter } from "../../actions/interpreter";
import { compileFormPage } from "../../compiler/form";
import type { FormPageMeta } from "../../compiler/types";
import { evaluate } from "../../expr/evaluate";
import { createDocumentState } from "../../state/createDocumentState";
import type { UIDLDocument, UIDLNode } from "../../types";
import { validateUidlSemantic, type SemanticIssue } from "../validateSemantic";

function documentWith(root: UIDLNode): UIDLDocument {
  return { version: "1.0.0", id: "doc", name: "Doc", root };
}

/** A document whose only expression is the visibility condition of its root. */
function withCondition(condition: unknown): UIDLDocument {
  return documentWith({
    id: "page",
    type: "Text",
    props: { value: "Hello" },
    visibility: { condition: condition as Record<string, unknown> },
  });
}

function issuesOf(document: UIDLDocument, code: SemanticIssue["code"]): SemanticIssue[] {
  return validateUidlSemantic(document).issues.filter((issue) => issue.code === code);
}

/** `levels` times `not` around a literal. */
function nested(levels: number): unknown {
  let expression: unknown = { literal: true };
  for (let level = 0; level < levels; level++) expression = { not: expression };
  return expression;
}

/** A condition as a broken generator or a hand edit leaves it: the operands are not a list. */
const UNREADABLE = { "==": 5 };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("validateUidlSemantic: expressions the grammar defines", () => {
  it.each([
    ["a literal", { literal: 5 }],
    ["a path", { path: "state.flag" }],
    ["a binding", { $bind: "state.flag" }],
    ["a wrapped expression", { $expr: { path: "state.flag" } }],
    ["a count", { agg: "count", over: "data.rows" }],
    ["a sum over a field", { agg: "sum", over: "data.rows", field: "total" }],
    ["a canonical comparison", { op: "eq", left: { path: "state.status" }, right: "open" }],
    ["a canonical not", { op: "not", v: { path: "state.flag" } }],
    ["a canonical if", { op: "if", test: true, then: 1, else: 2 }],
    ["a legacy comparison", { "==": [{ path: "state.count" }, 3] }],
    ["a legacy inequality", { "!=": [1, 2] }],
    ["nested legacy and and or", { and: [true, { or: [false, { path: "state.flag" }] }] }],
    ["a legacy not", { not: { path: "state.flag" } }],
    ["a legacy if", { if: [true, "a", "b"] }],
    ["a legacy coalesce", { "??": [{ path: "state.name" }, "anonymous"] }],
    ["a plain value", true],
  ])("accepts %s", (_name, condition) => {
    expect(validateUidlSemantic(withCondition(condition))).toMatchObject({ valid: true, issues: [] });
  });

  it("does not read the value of a literal as an expression", () => {
    expect(validateUidlSemantic(withCondition({ literal: UNREADABLE })).valid).toBe(true);
    expect(validateUidlSemantic(withCondition({ "==": [{ literal: [1, 2] }, { literal: {} }] })).valid).toBe(true);
    expect(validateUidlSemantic(withCondition({ literal: { $bind: "nowhere", $expr: UNREADABLE } })).valid).toBe(true);
  });

  it("reads a marked expression the way the renderer does: only what $expr holds", () => {
    const document = documentWith({
      id: "total",
      type: "Text",
      props: { value: { $expr: { path: "state.total" }, note: "kept by an editor" } },
    });

    expect(validateUidlSemantic(document).issues).toEqual([]);
  });
});

describe("validateUidlSemantic: expressions the grammar does not define", () => {
  it.each([
    ["operands that are not a list", UNREADABLE, /"==" takes a list of 2 operands/],
    ["too few operands", { "==": [1] }, /"==" takes a list of 2 operands, but it holds 1/],
    ["more than two operands of or", { or: [true, false, true] }, /"or" takes a list of 2 operands, but it holds 3.*Nest/],
    ["a legacy if without its else", { if: [true, 1] }, /"if" takes a list of 3 operands, but it holds 2/],
    ["a coalesce without a list", { "??": "x" }, /"\?\?" takes a list of 2 operands/],
    ["an unknown op", { op: "equals", left: 1, right: 1 }, /op "equals" is not part of the grammar/],
    ["an op that is not a name", { op: 5 }, /op 5 is not part of the grammar/],
    ["a binary op without its right operand", { op: "eq", left: 1 }, /op "eq" is missing "right"/],
    ["a not without its operand", { op: "not" }, /op "not" is missing "v"/],
    ["a canonical if without its else", { op: "if", test: true, then: 1 }, /op "if" is missing "else"/],
    ["an unknown reducer", { agg: "max", over: "data.rows", field: "total" }, /aggregate "max" is not one of sum, count and avg/],
    ["a sum without a field", { agg: "sum", over: "data.rows" }, /aggregate "sum" needs a "field"/],
    ["an aggregate without a collection", { agg: "count" }, /aggregate needs "over"/],
    ["an aggregate over something that is not a path", { agg: "count", over: 5 }, /"over" must hold the binding path of a collection/],
    ["an object with unknown keys", { equals: [1, 1] }, /keys? "equals"/],
    ["an empty object", {}, /empty object is not an expression/],
    ["a list", [1, 2], /list is not an expression/],
    ["a binding with a sibling key", { $bind: "state.x", fallback: 1 }, /"\$bind" must hold a string and be the only key/],
    ["a path that is not a string", { path: 5 }, /"path" must hold a string/],
  ])("reports %s", (_name, condition, message) => {
    const result = validateUidlSemantic(withCondition(condition));

    expect(result.valid).toBe(false);
    expect(issuesOf(withCondition(condition), "MALFORMED_EXPRESSION")).toEqual([
      { code: "MALFORMED_EXPRESSION", message: expect.stringMatching(message), path: "root.visibility.condition", nodeId: "page" },
    ]);
  });

  it("names the place of a malformed operand inside a well-formed expression", () => {
    const legacy = withCondition({ and: [{ path: "state.a" }, UNREADABLE] });
    const canonical = withCondition({ op: "and", left: true, right: { op: "if", test: UNREADABLE, then: 1, else: 2 } });

    expect(issuesOf(legacy, "MALFORMED_EXPRESSION").map((issue) => issue.path)).toEqual(["root.visibility.condition.and[1]"]);
    expect(issuesOf(canonical, "MALFORMED_EXPRESSION").map((issue) => issue.path)).toEqual(["root.visibility.condition.right.test"]);
  });

  it("reports an expression in a prop once, however often it is wrapped", () => {
    const document = documentWith({
      id: "total",
      type: "Text",
      props: { value: { $expr: { $expr: { "??": [UNREADABLE, 0] } } } },
    });

    expect(issuesOf(document, "MALFORMED_EXPRESSION")).toEqual([
      expect.objectContaining({ path: "root.props.value.$expr.$expr.??[0]", nodeId: "total" }),
    ]);
  });

  it("reports an expression in what an action sends", () => {
    const document = documentWith({
      id: "go",
      type: "Button",
      props: { label: "Go" },
      events: {
        onClick: {
          sequence: [
            { setState: { path: "total", value: { $expr: UNREADABLE } } },
            { command: { name: "order.approve", payload: { lines: [{ amount: { $expr: { op: "add", left: 1 } } }] } } },
          ],
        },
      },
    });

    expect(validateUidlSemantic(document).issues.map((issue) => [issue.code, issue.path, issue.nodeId])).toEqual([
      ["MALFORMED_EXPRESSION", "root.events.onClick.sequence[0].setState.value.$expr", "go"],
      ["MALFORMED_EXPRESSION", "root.events.onClick.sequence[1].command.payload.lines[0].amount.$expr", "go"],
    ]);
  });

  it("checks a binding inside an expression once", () => {
    const document = documentWith({
      id: "total",
      type: "Text",
      props: { value: { $expr: { "??": [{ $bind: "window.total" }, { $expr: { $bind: "state.total" } }] } } },
    });

    expect(validateUidlSemantic(document).issues).toEqual([
      expect.objectContaining({ code: "INVALID_BINDING_SCOPE", path: "root.props.value.$expr.??[0]", nodeId: "total" }),
    ]);
  });

  it("reports the condition of an if action wherever the action is nested", () => {
    const check = (answer: string) => ({ if: { condition: UNREADABLE, then: { setState: { path: "answer", value: answer } } } });
    const document = documentWith({
      id: "go",
      type: "Button",
      props: { label: "Go" },
      events: {
        onClick: [
          { sequence: [{ if: { condition: { path: "state.ready" }, then: check("then"), else: check("else") } }] },
          { mutate: { operation: "create", collection: "Invoice", onSuccess: check("saved"), onError: check("failed") } },
          { query: { target: "invoices", onSuccess: check("loaded") } },
        ],
      },
    });

    expect(validateUidlSemantic(document).issues.map((issue) => [issue.code, issue.path, issue.nodeId])).toEqual([
      ["MALFORMED_EXPRESSION", "root.events.onClick[0].sequence[0].if.then.if.condition", "go"],
      ["MALFORMED_EXPRESSION", "root.events.onClick[0].sequence[0].if.else.if.condition", "go"],
      ["MALFORMED_EXPRESSION", "root.events.onClick[1].mutate.onSuccess.if.condition", "go"],
      ["MALFORMED_EXPRESSION", "root.events.onClick[1].mutate.onError.if.condition", "go"],
      ["MALFORMED_EXPRESSION", "root.events.onClick[2].query.onSuccess.if.condition", "go"],
    ]);
  });

  it("reports a path to the event in the condition of an action, which no action can resolve", () => {
    const whenChecked = {
      if: {
        condition: { "==": [{ path: "event.checked" }, true] },
        then: { setState: { path: "answer", value: "met" } },
        else: { setState: { path: "answer", value: "not met" } },
      },
    };
    const store = createDocumentState({});
    new ActionInterpreter({ stateStore: store.getState() }).run(whenChecked, { checked: true });
    const document = documentWith({ id: "agree", type: "Checkbox", props: { label: "Agree" }, events: { onChange: whenChecked } });

    expect(store.getState().state.answer).toBe("not met");
    expect(validateUidlSemantic(document).issues).toEqual([
      {
        code: "INVALID_BINDING_SCOPE",
        message: 'Binding path "event.checked" must start with a valid scope (local, state, session, route, data)',
        path: "root.events.onChange.if.condition.==[0].path",
        nodeId: "agree",
      },
    ]);
  });

  it("reports the condition of a table's row action", () => {
    const document: UIDLDocument = {
      ...documentWith({
        id: "table",
        type: "DataTable",
        props: {
          dataSource: "invoices",
          columns: [{ key: "id", label: "Invoice" }],
          rowActions: [
            { label: "Open", visibleWhen: { "==": [{ path: "data.row.status" }, "Draft"] } },
            { label: "Cancel", visibleWhen: UNREADABLE },
            { label: "Print" },
          ],
        },
      }),
      dataSources: { invoices: [] },
    };

    expect(validateUidlSemantic(document).issues).toEqual([
      expect.objectContaining({ code: "MALFORMED_EXPRESSION", path: "root.props.rowActions[1].visibleWhen", nodeId: "table" }),
    ]);
  });

  it("reports a path that names no render scope", () => {
    const missingPrefix = withCondition({ "==": [{ path: "status" }, "open"] });
    const eventInRender = withCondition({ op: "eq", left: { $bind: "event.value" }, right: 1 });
    const aggregate = withCondition({ agg: "count", over: "rows" });

    expect(issuesOf(missingPrefix, "INVALID_BINDING_SCOPE")).toEqual([
      expect.objectContaining({ message: expect.stringContaining('"status"'), path: "root.visibility.condition.==[0].path", nodeId: "page" }),
    ]);
    expect(issuesOf(eventInRender, "INVALID_BINDING_SCOPE").map((issue) => issue.path)).toEqual(["root.visibility.condition.left"]);
    expect(issuesOf(aggregate, "INVALID_BINDING_SCOPE").map((issue) => issue.path)).toEqual(["root.visibility.condition.over"]);
  });

  it("reports an expression that is nested deeper than the evaluator follows", () => {
    // Outside production the evaluator warns when it gives up.
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const followed = nested(64);
    const tooDeep = nested(65);

    expect(evaluate(followed, {})).toBe(true);
    expect(evaluate(tooDeep, {})).toBeUndefined();
    expect(validateUidlSemantic(withCondition(followed)).valid).toBe(true);
    expect(issuesOf(withCondition(tooDeep), "MALFORMED_EXPRESSION")).toEqual([
      expect.objectContaining({ message: expect.stringMatching(/deeper than 64 levels/) }),
    ]);
  });
});

describe("validateUidlSemantic: what the recipes write", () => {
  it("finds no malformed expression in a form with workflow transitions", () => {
    const meta: FormPageMeta = {
      name: "leads",
      label: { id: "Prospek", en: "Leads" },
      titleField: "title",
      fields: [{ key: "title", label: { id: "Judul", en: "Title" }, widget: "TextField", required: true }],
      states: {
        field: "stage",
        values: ["new", "qualified", "proposal", "won", "lost"],
        initial: "new",
        transitions: [
          { name: "qualify", label: { id: "Kualifikasi", en: "Qualify" }, from: ["new"], to: "qualified" },
          { name: "win", label: { id: "Menang", en: "Win" }, from: ["qualified", "proposal"], to: "won" },
          { name: "lose", label: { id: "Kalah", en: "Lose" }, from: ["new", "qualified", "proposal"], to: "lost" },
        ],
      },
    };

    const document = compileFormPage(meta, "LEAD-001", { hostCapabilities: { collections: ["leads"], commands: [] } });

    expect(issuesOf(document, "MALFORMED_EXPRESSION")).toEqual([]);
    expect(issuesOf(document, "INVALID_BINDING_SCOPE")).toEqual([]);
  });
});
