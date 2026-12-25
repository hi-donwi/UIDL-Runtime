import { StrictMode, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { renderUIDocument } from "../renderDocument";
import { createDocumentState } from "../../state/createDocumentState";
import { validateUidlSemantic } from "../../validate/validateSemantic";
import type { UIDLDefinition, UIDLDocument, UIDLNode } from "../../types";

const GIVEN = { $bind: "param.x" };
const WRITE = { setState: { path: "n", value: 1 } };
const params: UIDLDefinition["params"] = { x: { type: "action" } };

function documentOf(children: UIDLNode[], definitions: Record<string, UIDLDefinition>, more: Partial<UIDLDocument> = {}): UIDLDocument {
  return { version: "1.0", id: "actions", name: "Actions", root: { id: "page", type: "Column", children }, definitions, ...more };
}

const button: UIDLDefinition = { id: "button", type: "Button", params, props: { label: "Go" }, events: { onClick: GIVEN as never } };

/** Components inside one another, each of which gives the next one `handedOn`. */
function passingOn(levels: number, handedOn: unknown): UIDLDocument {
  const definitions: Record<string, UIDLDefinition> = { [`d${levels}`]: button };
  for (let level = 0; level < levels; level++) {
    const next = { id: `next${level}`, type: "Column", componentId: `d${level + 1}`, args: { x: handedOn } };
    definitions[`d${level}`] = { id: `c${level}`, type: "Column", params, children: [next] };
  }
  return documentOf([{ id: "first", type: "Column", componentId: "d0", args: { x: WRITE } }], definitions);
}

/** An action of about `size` JSON values. */
const large = (size: number) => ({ setState: { path: "n", value: Array.from({ length: size }, () => 0) } });

const renderers: [string, (document: UIDLDocument) => ReactNode][] = [
  ["UIDocumentRenderer", (document) => <UIDocumentRenderer document={document} errorFallback={(report) => <p role="alert">{`${report.code}: ${report.message}`}</p>} />],
  ["renderUIDocument", (document) => renderUIDocument(document)],
];

describe.each(renderers)("%s · the actions that components are given", (name, show) => {
  /** What the document is refused with, or `undefined` when it is shown. */
  function refusalOf(document: UIDLDocument): string | undefined {
    if (name === "UIDocumentRenderer") {
      const { unmount } = render(<>{show(document)}</>);
      const text = screen.queryByRole("alert")?.textContent ?? undefined;
      unmount();
      return text;
    }
    try {
      show(document);
      return undefined;
    } catch (error) {
      return `${(error as { code: string }).code}: ${(error as Error).message}`;
    }
  }

  it.each([
    ["a list", [GIVEN, GIVEN]],
    ["both branches of an if", { if: { condition: { literal: true }, then: GIVEN, else: GIVEN } }],
  ])("are refused when they double with every component, in %s", (_shape, twice) => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(refusalOf(passingOn(4, twice))).toBeUndefined();
    expect(refusalOf(passingOn(60, twice))).toBe("RENDER: [uidl-runtime] The actions that components are given are more than 1000000 values");
  });

  it("are counted over the whole document", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const buttons = (count: number) =>
      documentOf(
        Array.from({ length: count }, (_, index) => ({ id: `b${index}`, type: "Button", componentId: "button", args: { x: large(100_000) } })),
        { button },
      );

    // Each is counted as it is given and where the button reads it.
    expect(refusalOf(buttons(4))).toBeUndefined();
    expect(refusalOf(buttons(5))).toContain("more than 1000000 values");
  });

  it("are refused when they are nested too deep", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const nested = (depth: number) => {
      let value: unknown = 0;
      for (let level = 0; level < depth; level++) value = [value];
      return documentOf([{ id: "b", type: "Button", componentId: "button", args: { x: { setState: { path: "n", value } } } }], { button });
    };

    expect(refusalOf(nested(500))).toBeUndefined();
    expect(refusalOf(nested(20_000))).toBe("RENDER: [uidl-runtime] The actions that components are given are nested deeper than 512 levels");
  });
});

describe("UIDocumentRenderer · the actions of one pass", () => {
  it("tells the host once that the document failed", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onError = vi.fn();

    render(<UIDocumentRenderer document={passingOn(60, [GIVEN, GIVEN])} onError={onError} />);

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "RENDER", fatal: true, source: "render" }));
  });

  it.each([
    ["alone", (shown: ReactNode) => shown],
    ["in StrictMode", (shown: ReactNode) => <StrictMode>{shown}</StrictMode>],
  ])("do not add up over the writes to the state, %s", (_name, wrap) => {
    const labelled: UIDLDefinition = { ...button, params: { ...params, label: { type: "string" } }, props: { label: { $bind: "param.label" } } };
    const document = documentOf(
      [{ id: "b", type: "Button", componentId: "button", args: { x: large(100_000), label: { $bind: "state.label" } } }],
      { button: labelled },
    );
    const store = createDocumentState({ label: "0" }).getState();
    render(wrap(<UIDocumentRenderer document={document} stateStore={store} />));

    for (let write = 1; write <= 12; write++) act(() => store.setState("label", String(write)));

    expect(screen.getByRole("button", { name: "12" })).toBeInTheDocument();
  });
});

describe("validateUidlSemantic · the actions that components are given", () => {
  const codesOf = (document: UIDLDocument) => validateUidlSemantic(document).issues.map((issue) => issue.code);
  const written = (id: string, x: unknown, more: Partial<UIDLNode> = {}): UIDLNode => ({ id, type: "Button", componentId: "button", args: { x }, ...more });
  const nested = (depth: number) => {
    let value: unknown = 0;
    for (let level = 0; level < depth; level++) value = [value];
    return { setState: { path: "n", value } };
  };

  it.each([
    ["that double with every component", passingOn(4, [GIVEN, GIVEN]), passingOn(60, [GIVEN, GIVEN])],
    ["of many instances", documentOf([1, 2, 3, 4].map((n) => written(`b${n}`, large(100_000))), { button }), documentOf([1, 2, 3, 4, 5].map((n) => written(`b${n}`, large(100_000))), { button })],
    [
      "of a repeated instance",
      documentOf([written("b", large(10_000), { repeat: { dataSource: Array.from({ length: 30 }, () => 0) } })], { button }),
      documentOf([written("b", large(10_000), { repeat: { dataSource: Array.from({ length: 60 }, () => 0) } })], { button }),
    ],
    ["that are nested too deep", documentOf([written("b", nested(500))], { button }), documentOf([written("b", nested(600))], { button })],
  ])("reports those %s, as rendering refuses them", (_name, allowed, refused) => {
    expect(codesOf(allowed)).toEqual([]);
    expect(() => renderUIDocument(allowed)).not.toThrow();
    expect(codesOf(refused)).toEqual(["COMPONENT_ACTIONS_EXCEEDED"]);
    expect(() => renderUIDocument(refused)).toThrow("The actions that components are given");
  });

  it("reports those that a variant gives for the state the document starts with", () => {
    const wrapper: UIDLDefinition = {
      id: "wrapper",
      type: "Column",
      params: { size: { type: "string", enum: ["small", "large"] } },
      variants: { size: { large: { inner: { args: { x: large(600_000) } } } } },
      children: [written("inner", WRITE)],
    };
    const document = (size: string) =>
      documentOf([{ id: "w", type: "Column", componentId: "wrapper", args: { size: { $bind: "state.size" } } }], { wrapper, button }, { state: { size } });

    expect(codesOf(document("small"))).toEqual([]);
    expect(codesOf(document("large"))).toEqual(["COMPONENT_ACTIONS_EXCEEDED"]);
  });

  it("still reports too many nodes", () => {
    const rows = { dataSource: Array.from({ length: 400 }, () => 0) };
    const document = documentOf([{ id: "outer", type: "Column", repeat: rows, children: [{ id: "inner", type: "Column", repeat: rows, children: [written("b", WRITE)] }] }], { button });

    expect(codesOf(document)).toEqual(["NODE_COUNT_EXCEEDED"]);
  });

  it("answers for a component that is nested deeper than the call stack", () => {
    let content: UIDLNode = { id: "leaf", type: "Column" };
    for (let depth = 0; depth < 50_000; depth++) content = { id: `n${depth}`, type: "Column", children: [content] };
    const document = documentOf([written("b", WRITE)], { button: { ...button, children: [content] } });

    const messages = validateUidlSemantic(document).issues.map((issue) => issue.message);
    expect(messages.filter((message) => message.includes("too deeply to be checked"))).toHaveLength(1);
  });

  it.each<[string, unknown, unknown]>([
    ["a path that is no text", { x: { $bind: 5 }, y: { $bind: null } }, {}],
    ["an expression of no known form", { x: WRITE, y: { $expr: null } }, {}],
    ["an operator that is not known", { x: WRITE, y: { $expr: { op: 7, args: 3 } } }, {}],
    ["an aggregate over nothing", { x: WRITE, y: { $expr: { agg: "sum", over: 4 } } }, {}],
    ["arguments that are a list", [1], { children: [], props: [], events: 4, slots: { a: 1 } }],
    ["variants that are no record", { x: WRITE, y: true }, { variants: { y: { true: { button: { props: 3, args: "a", style: null } } } } }],
    ["content that is wrong all over", { x: WRITE, y: "a" }, { repeat: { dataSource: { $bind: "param.y.z" } }, visibility: { condition: { agg: "sum", over: "param.y" } } }],
  ])("answers for a document with %s", (_name, args, content) => {
    const broken = { ...button, params: { ...params, y: { type: "string" } }, ...(content as object) } as UIDLDefinition;
    const document = documentOf([{ id: "b", type: "Button", componentId: "button", args: args as never }], { button: broken });

    expect(() => validateUidlSemantic(document)).not.toThrow();
  });
});
