import { describe, expect, it } from "vitest";
import { validateUidlSemantic, type SemanticValidationOptions } from "../validateSemantic";

const column = (id: string, more: object = {}) => ({ id, type: "Column", ...more });

function issuesOf(root: unknown, more: object = {}, options?: SemanticValidationOptions) {
  const document = { version: "1.0", id: "nodes", name: "Nodes", root, ...more };
  return validateUidlSemantic(document as never, options).issues;
}

describe("validateUidlSemantic · a node that is not an object", () => {
  it.each([
    [null, "null"],
    [undefined, "undefined"],
    [7, "number"],
    ["text", "string"],
    [[], "a list"],
  ])("is reported among the children: %j", (child, received) => {
    expect(issuesOf(column("page", { children: [column("first"), child] }))).toEqual([
      { code: "INVALID_NODE", message: `Node at root.children[1] must be an object, received ${received}`, path: "root.children[1]" },
    ]);
  });

  it("is reported in a slot, and the nodes beside it are still checked", () => {
    const issues = issuesOf(column("page", { slots: { footer: [null, column("page")] } }));

    expect(issues.map(({ code, path }) => [code, path])).toEqual([
      ["INVALID_NODE", "root.slots.footer[0]"],
      ["DUPLICATE_NODE_ID", "root.slots.footer[1]"],
    ]);
  });

  it("is reported in a component with variants and default actions", () => {
    const card = column("card", {
      params: {
        tone: { type: "string", enum: ["calm", "loud"], default: "calm" },
        press: { type: "action", default: { setState: { path: "n", value: 1 } } },
      },
      variants: { tone: { loud: { title: { props: { value: "!" } } } } },
      children: [null, { id: "title", type: "Text", props: { value: "" }, events: { onClick: { $bind: "param.press" } } }],
    });
    const issues = issuesOf(column("page", { children: [column("c", { componentId: "card" })] }), { definitions: { card } });

    expect(issues.map(({ code, path }) => [code, path])).toEqual([["INVALID_NODE", "definitions.card.children[0]"]]);
  });

  it("counts for the limits of depth and of nodes", () => {
    const page = column("page", { children: [null, null, null] });

    expect(issuesOf(page, {}, { maxDepth: 1 }).filter(({ code }) => code === "TREE_DEPTH_EXCEEDED")).toHaveLength(3);
    expect(issuesOf(page, {}, { maxNodeCount: 2 }).map(({ code }) => code)).toEqual(["INVALID_NODE", "NODE_COUNT_EXCEEDED"]);
  });

  it.each([
    [null, "null"],
    [undefined, "undefined"],
    ["text", "string"],
    [[], "a list"],
  ])("is reported as the root, and as a definition: %j", (node, received) => {
    const invalid = (path: string) => ({ code: "INVALID_NODE", message: `Node at ${path} must be an object, received ${received}`, path });

    expect(issuesOf(node)).toEqual([invalid("root")]);
    expect(issuesOf(column("page"), { definitions: { card: node, other: column("other") } })).toEqual([invalid("definitions.card")]);
  });

  it("is reported for a document without a root, whose definitions are still checked", () => {
    const document = { version: "1.0", id: "nodes", name: "Nodes", definitions: { card: { type: "Column" } } };
    const { valid, issues } = validateUidlSemantic(document as never);

    expect(valid).toBe(false);
    expect(issues.map(({ code, path }) => [code, path])).toEqual([
      ["INVALID_NODE", "root"],
      ["EMPTY_NODE_ID", "definitions.card"],
    ]);
  });
});
