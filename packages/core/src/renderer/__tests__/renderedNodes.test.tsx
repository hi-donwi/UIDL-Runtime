import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { renderUIDocument, type RenderOptions } from "../renderDocument";
import { DEFAULT_MAX_RENDERED_NODE_COUNT, countRenderedNodes } from "../renderedNodes";
import { createRegistry } from "../../registry/registry";
import { createDocumentState } from "../../state/createDocumentState";
import { validateUidlSemantic } from "../../validate/validateSemantic";
import type { UIDLDocument, UIDLNode } from "../../types";

function documentOf(root: UIDLNode, more: Partial<UIDLDocument> = {}): UIDLDocument {
  return { version: "1.0", id: "orders", name: "Orders", root, ...more };
}

const text = (id: string, value: unknown): UIDLNode => ({ id, type: "Text", props: { value } });
const card = (id: string, children?: UIDLNode[]): UIDLNode => ({ id, type: "Container", componentId: "card", children });
const definitions: Record<string, UIDLNode> = {
  card: { id: "card-root", type: "Container", children: [text("default", "Nothing here")], slots: { footer: [text("note", "Note")] } },
};

/** Both ways to render a document: as components of their own, and in a single pass. */
const renderers: [string, (document: UIDLDocument, options?: RenderOptions) => ReactNode][] = [
  ["UIDocumentRenderer", (document, options) => <UIDocumentRenderer document={document} {...options} />],
  ["renderUIDocument", (document, options) => renderUIDocument(document, options)],
];

/** A document of `levels` definitions, each of which holds ten instances of the next. */
function growing(levels: number): UIDLDocument {
  const chain = Array.from({ length: levels }, (_, level): [string, UIDLNode] => [
    `level${level}`,
    {
      id: `root${level}`,
      type: "Column",
      children: Array.from({ length: 10 }, (_, k) =>
        level + 1 < levels ? { id: `n${level}-${k}`, type: "Column", componentId: `level${level + 1}` } : text(`n${level}-${k}`, "x"),
      ),
    },
  ]);
  return documentOf({ id: "page", type: "Column", componentId: "level0" }, { definitions: Object.fromEntries(chain) });
}

/** A document of `levels` nodes inside one another, each repeated over the same ten rows. */
function repeating(levels: number): UIDLDocument {
  let node = text("leaf", "x");
  for (let level = 0; level < levels; level++) {
    node = { id: `repeat${level}`, type: "Column", repeat: { dataSource: "rows", itemName: `row${level}` }, children: [node] };
  }
  return documentOf({ id: "page", type: "Column", children: [node] }, { dataSources: { rows: Array.from({ length: 10 }, (_, k) => k) } });
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(renderers)("an instance inside another, in %s", (_name, show) => {
  it("is rendered when both are of one definition", () => {
    render(<>{show(documentOf(card("outer", [card("inner", [text("deep", "Deep")])]), { definitions }))}</>);

    const inner = screen.getByText("Deep").closest('[data-node-id="inner"]');
    expect(inner?.closest('[data-node-id="outer"]')).not.toBeNull();
  });

  it("is rendered from a slot the outer one is given", () => {
    const outer: UIDLNode = { ...card("outer", []), slots: { footer: [card("inner", [text("deep", "Deep")])] } };

    render(<>{show(documentOf(outer, { definitions }))}</>);

    expect(screen.getByText("Deep")).toBeInTheDocument();
  });

  it("is rendered for each item of a repeated instance", () => {
    const outer: UIDLNode = { ...card("outer", [card("inner", [text("deep", { $bind: "local.row" })])]), repeat: { dataSource: ["A", "B"], itemName: "row" } };

    render(<>{show(documentOf(outer, { definitions }))}</>);

    expect(screen.getByText("A")).toBeInTheDocument();
    expect(screen.getByText("B")).toBeInTheDocument();
  });

  it("is left out when a definition gives an instance of itself to another one", () => {
    const panel: UIDLNode = { id: "panel-root", type: "Column", children: [text("title", "Panel"), card("body", [{ id: "again", type: "Column", componentId: "panel" }])] };

    render(<>{show(documentOf({ id: "page", type: "Column", componentId: "panel" }, { definitions: { ...definitions, panel } }))}</>);

    expect(screen.getAllByText("Panel")).toHaveLength(1);
    expect(console.warn).toHaveBeenCalledWith("[uidl-runtime] Circular componentId reference detected: panel -> panel");
  });

  it("is left out when it names a member every object has", () => {
    render(<>{show(documentOf({ id: "page", type: "Column", children: [{ id: "first", type: "Column", componentId: "constructor" }, text("rest", "Rest")] }, { definitions }))}</>);

    expect(screen.getByText("Rest")).toBeInTheDocument();
    expect(console.warn).toHaveBeenCalledWith("[uidl-runtime] Unknown componentId: constructor");
  });
});

describe.each(renderers)("a row of data, in %s", (_name, show) => {
  it("is not read as a binding or an expression", () => {
    const seen: unknown[] = [];
    const Row = (props: Record<string, unknown>) => {
      seen.push(props.row);
      return null;
    };
    const registry = createRegistry();
    registry.register({ type: "Row", component: Row, category: "data", acceptsChildren: false });
    const rows = [{ $bind: "session.token" }, { $expr: { literal: 1 } }];
    const list: UIDLNode = { id: "list", type: "Row", repeat: { dataSource: "rows", itemName: "row" } };

    render(<>{show(documentOf(list, { dataSources: { rows } }), { session: { token: "secret" }, registry })}</>);

    expect(seen).toEqual(rows);
  });
});

describe("the number of nodes a document renders", () => {
  const dataSources = { rows: [1, 2, 3], none: [] };
  const list = (source: unknown): UIDLNode => ({ id: "list", type: "Column", repeat: { dataSource: source, itemName: "row" }, children: [text("cell", "x"), card("card")] });

  it.each<[string, UIDLNode, number]>([
    ["a plain tree", { id: "page", type: "Column", children: [text("a", "a"), text("b", "b")] }, 3],
    ["an instance with the content of its definition", card("one"), 3],
    ["an instance with content of its own", card("one", [text("a", "a"), text("b", "b")]), 4],
    ["an instance without children", card("one", []), 2],
    ["an instance with a slot of its own", { ...card("one"), slots: { footer: [], extra: [text("a", "a"), text("b", "b")] } }, 4],
    ["an instance inside another", card("one", [card("two", [card("three")])]), 7],
    ["a repeat over a data source", list("rows"), 15],
    ["a repeat over a list of its own", list(["a", "b"]), 10],
    ["a repeat over a source there is none of", list("missing"), 5],
    ["a repeat of an instance", { ...card("one"), repeat: { dataSource: "rows" } }, 9],
    ["a custom node, which shows no slots and is not repeated", { id: "map", type: "custom", props: { component: "Map" }, repeat: { dataSource: "rows" }, children: [text("a", "a")], slots: { extra: [text("b", "b")] } }, 2],
  ])("is counted for %s", (_name, root, expected) => {
    const document = documentOf(root, { definitions, dataSources });

    const html = renderToStaticMarkup(<>{renderUIDocument(document)}</>);

    expect(html.split("data-node-id=").length - 1).toBe(expected);
    expect(countRenderedNodes(root, { definitions, data: dataSources }, 1000)).toBe(expected);
  });

  it("counts a repeated node without items as one", () => {
    expect(countRenderedNodes(list("none"), { definitions, data: dataSources }, 1000)).toBe(1);
  });

  it("is not counted further than the limit", () => {
    const deep = growing(12);

    const start = performance.now();
    const count = countRenderedNodes(deep.root, { definitions: deep.definitions, data: undefined }, DEFAULT_MAX_RENDERED_NODE_COUNT);

    expect(count).toBe(DEFAULT_MAX_RENDERED_NODE_COUNT + 1);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("is counted for a tree deeper than the call stack", () => {
    let root = text("leaf", "x");
    for (let depth = 1; depth < 50_000; depth++) root = { id: `n${depth}`, type: "Column", children: [root] };

    expect(countRenderedNodes(root, { definitions: undefined, data: undefined }, DEFAULT_MAX_RENDERED_NODE_COUNT)).toBe(50_000);
  });

  it.each([null, 7, "text", [], { children: [null, 3, {}] }, { children: {}, slots: [null], repeat: "x", componentId: 5 }])(
    "is counted for a tree that is not valid: %j",
    (root) => {
      expect(() => countRenderedNodes(root, { definitions: { a: null }, data: undefined }, 1000)).not.toThrow();
    },
  );
});

describe.each([
  ["definitions that hold one another", growing(8)],
  ["repeated nodes inside one another", repeating(8)],
])("a small document that renders a hundred million nodes, by %s", (_name, document) => {
  it("is not valid", () => {
    const result = validateUidlSemantic(document);

    expect(result.nodeCount).toBeLessThan(200);
    expect(result.issues.map((issue) => issue.code)).toEqual(["NODE_COUNT_EXCEEDED"]);
    expect(result.issues[0].message).toContain("maxRenderedNodeCount");
  });

  it("makes UIDocumentRenderer show its fallback and tell the host", () => {
    const onError = vi.fn();

    render(<UIDocumentRenderer document={document} onError={onError} />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "RENDER",
        message: "[uidl-runtime] The document renders more than 100000 nodes (maxRenderedNodeCount)",
        fatal: true,
      }),
    );
  });

  it("makes renderUIDocument throw", () => {
    expect(() => renderUIDocument(document)).toThrow("more than 100000 nodes");
  });
});

describe("the limit of the host", () => {
  it("holds for the validator and both renderers", () => {
    const document = growing(2);

    expect(validateUidlSemantic(document, { maxRenderedNodeCount: 111 }).valid).toBe(true);
    expect(validateUidlSemantic(document, { maxRenderedNodeCount: 110 }).valid).toBe(false);
    expect(() => renderUIDocument(document, { maxRenderedNodeCount: 111 })).not.toThrow();
    expect(() => renderUIDocument(document, { maxRenderedNodeCount: 110 })).toThrow("more than 110 nodes");

    const { rerender } = render(<UIDocumentRenderer document={document} maxRenderedNodeCount={111} />);
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(<UIDocumentRenderer document={document} maxRenderedNodeCount={110} />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("holds for rows that arrive later", () => {
    const document = documentOf(
      { id: "page", type: "Column", children: [{ ...text("row", { $bind: "local.row" }), repeat: { dataSource: "rows", itemName: "row" } }] },
      { dataSources: { rows: { $query: { entity: "rows" } } } },
    );
    const store = createDocumentState({ $data: { rows: { rows: ["A", "B"] } } }).getState();
    const onError = vi.fn();

    render(<UIDocumentRenderer document={document} stateStore={store} maxRenderedNodeCount={4} onError={onError} />);
    expect(screen.getByText("B")).toBeInTheDocument();

    act(() => store.setState("$data.rows.rows", ["A", "B", "C"]));
    expect(screen.getByText("C")).toBeInTheDocument();
    expect(onError).not.toHaveBeenCalled();

    act(() => store.setState("$data.rows.rows", ["A", "B", "C", "D"]));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
