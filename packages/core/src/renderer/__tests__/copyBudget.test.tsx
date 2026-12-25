import { StrictMode, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { renderUIDocument } from "../renderDocument";
import { createDocumentState } from "../../state/createDocumentState";
import { validateUidlSemantic } from "../../validate/validateSemantic";
import type { UIDLDefinition, UIDLDocument, UIDLNode } from "../../types";

const GIVEN = { $bind: "param.x" };
const GIVEN_ROWS = { $bind: "param.rows" } as never;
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
  it("reports too many of them where it makes the instances to count the nodes", () => {
    const document = passingOn(60, [GIVEN, GIVEN]);
    document.definitions!.rows = {
      id: "rows",
      type: "Column",
      params: { rows: { type: "array" } },
      children: [{ id: "row", type: "Column", repeat: { dataSource: GIVEN_ROWS } }],
    };

    expect(validateUidlSemantic(document).issues.map((issue) => issue.code)).toContain("COMPONENT_ACTIONS_EXCEEDED");
  });
});
