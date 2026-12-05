import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { rowWindowFor } from "../../components/rowWindow";
import { createDocumentState } from "../../state/createDocumentState";
import type { UIDLDocument } from "../../types";

/**
 * A long DataTable renders the rows near the screen and a spacer row for the rest (ADR-0020).
 * jsdom lays nothing out, so these tests give the table a layout: a header and rows 49px tall,
 * in a region 600px tall that scrolls (`bounded`), or in a page that the window scrolls
 * (`page`, a viewport of `window.innerHeight`, 768px in jsdom).
 */
const PITCH = 49;
const HEADER = 49;
const REGION = 600;

interface Layout {
  mode: "bounded" | "page";
  /** How far the region, or the page, is scrolled. */
  scroll: number;
  /** How far down the page the table starts. */
  offset?: number;
  /** A transform on an ancestor that makes everything on screen this many times as large. */
  scale?: number;
}

function stubLayout(layout: Layout, rowCount: number) {
  const box = (top: number, height: number) => {
    const scale = layout.scale ?? 1;
    return {
      top: top * scale,
      bottom: (top + height) * scale,
      height: height * scale,
      left: 0,
      right: 1000 * scale,
      width: 1000 * scale,
      x: 0,
      y: top * scale,
      toJSON: () => ({}),
    } as DOMRect;
  };
  // The table's own pixels, which a transform does not change.
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.tagName === "TBODY" ? rowCount * PITCH : 0;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const offset = layout.offset ?? 0;
    const tableTop = layout.mode === "page" ? offset - layout.scroll : offset;
    const bodyTop = tableTop + HEADER - (layout.mode === "bounded" ? layout.scroll : 0);
    if (this.getAttribute("role") === "region") {
      return layout.mode === "bounded" ? box(tableTop, REGION) : box(tableTop, HEADER + rowCount * PITCH);
    }
    if (this.tagName === "TBODY") return box(bodyTop, rowCount * PITCH);
    const rowIndex = Number(this.getAttribute("aria-rowindex"));
    if (this.tagName === "TR" && rowIndex >= 2) return box(bodyTop + (rowIndex - 2) * PITCH, PITCH);
    return box(0, 0);
  });
}

function tableDocument(columns: Array<Record<string, unknown>>, props: Record<string, unknown> = {}): UIDLDocument {
  return {
    version: "1.0.0",
    id: "window-doc",
    name: "Window",
    dataSources: { invoices: { $query: { collection: "Invoice" } } },
    root: { id: "table", type: "DataTable", props: { dataSource: "invoices", paginate: false, columns, ...props } },
  } as UIDLDocument;
}

function tableElement(
  rowCount: number,
  columns: Array<Record<string, unknown>> = [{ key: "label", label: "Label" }],
  props?: Record<string, unknown>,
) {
  const rows = Array.from({ length: rowCount }, (_, i) => ({ id: `R${i}`, label: `row ${i}` }));
  const store = createDocumentState({ $data: { invoices: { rows } } }).getState();
  return <UIDocumentRenderer document={tableDocument(columns, props)} stateStore={store} />;
}

function renderTable(rowCount: number, columns?: Array<Record<string, unknown>>, props?: Record<string, unknown>) {
  return render(tableElement(rowCount, columns, props));
}

/** The numbers of the rows rendered, top to bottom. */
function rowNumbers(root: ParentNode = document): number[] {
  return Array.from(root.querySelectorAll('tbody tr[data-row-id] th[scope="row"]')).map((cell) => Number(cell.textContent));
}

function spacerHeights(root: ParentNode = document): string[] {
  return Array.from(root.querySelectorAll<HTMLElement>("tbody tr[data-row-spacer]")).map((row) => row.style.height);
}

const range = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, i) => first + i);

const nextFrames = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DataTable windowing", () => {
  it("renders the rows near the screen of a table of 1,000 rows, and a spacer for the rest", () => {
    stubLayout({ mode: "bounded", scroll: 0 }, 1000);
    renderTable(1000);
    // 12 rows meet the region; 10 more below, rounded up to a step of 10.
    expect(rowNumbers()).toEqual(range(1, 30));
    expect(spacerHeights()).toEqual([`${970 * PITCH - 1}px`]);
  });

  it("moves its rows with the scroll of its region", async () => {
    const layout: Layout = { mode: "bounded", scroll: 0 };
    stubLayout(layout, 1000);
    const { container } = renderTable(1000);
    layout.scroll = 500 * PITCH;
    fireEvent.scroll(container.querySelector('[role="region"]') as HTMLElement);
    await nextFrames();
    expect(rowNumbers()).toEqual(range(481, 530));
    expect(spacerHeights()).toEqual([`${480 * PITCH}px`, `${470 * PITCH - 1}px`]);
  });

  it("follows the scroll of the page when the table is as tall as its rows", async () => {
    const layout: Layout = { mode: "page", scroll: 0 };
    stubLayout(layout, 1000);
    renderTable(1000);
    expect(rowNumbers()).toHaveLength(30);
    layout.scroll = 300 * PITCH;
    fireEvent.scroll(document);
    await nextFrames();
    expect(rowNumbers()).toEqual(range(281, 330));
  });

  it("renders the first rows of a table below the screen and the last rows of one above it", () => {
    stubLayout({ mode: "page", scroll: 0, offset: 2000 }, 1000);
    const below = renderTable(1000);
    expect(rowNumbers()).toEqual(range(1, 10));
    expect(spacerHeights()).toEqual([`${990 * PITCH - 1}px`]);
    below.unmount();
    vi.restoreAllMocks();

    stubLayout({ mode: "page", scroll: HEADER + 1000 * PITCH + 500 }, 1000);
    renderTable(1000);
    expect(rowNumbers()).toEqual(range(991, 1000));
    expect(spacerHeights()).toEqual([`${990 * PITCH}px`]);
  });

  it("sizes its spacers in its own pixels under a transform that scales it", () => {
    // Half as large on screen: the region shows 300px of rows 24.5px apart, as many as unscaled.
    stubLayout({ mode: "bounded", scroll: 0, scale: 0.5 }, 1000);
    renderTable(1000);
    expect(rowNumbers()).toEqual(range(1, 30));
    expect(spacerHeights()).toEqual([`${970 * PITCH - 1}px`]);
  });

  it("follows a scroll in a shadow root further out than the one the table is in", async () => {
    const layout: Layout = { mode: "page", scroll: 0 };
    stubLayout(layout, 1000);
    const outerHost = document.createElement("div");
    document.body.appendChild(outerHost);
    const outer = outerHost.attachShadow({ mode: "open" });
    const scroller = document.createElement("div");
    outer.appendChild(scroller);
    const innerHost = document.createElement("div");
    scroller.appendChild(innerHost);
    const inner = innerHost.attachShadow({ mode: "open" });
    const mount = document.createElement("div");
    inner.appendChild(mount);
    const root = createRoot(mount);
    act(() => root.render(tableElement(1000)));
    try {
      expect(rowNumbers(inner)).toEqual(range(1, 30));
      layout.scroll = 300 * PITCH;
      // A scroll does not leave the shadow root it happens in.
      fireEvent.scroll(scroller);
      await nextFrames();
      expect(rowNumbers(inner)).toEqual(range(281, 330));
    } finally {
      act(() => root.unmount());
      outerHost.remove();
    }
  });

  it("tells assistive technology how many rows the table has and which ones it holds", () => {
    stubLayout({ mode: "bounded", scroll: 0 }, 1000);
    const { container } = renderTable(1000);
    expect(container.querySelector("table")?.getAttribute("aria-rowcount")).toBe("1001");
    expect(container.querySelector("thead tr")?.getAttribute("aria-rowindex")).toBe("1");
    const indexes = Array.from(container.querySelectorAll("tbody tr[data-row-id]")).map((row) => row.getAttribute("aria-rowindex"));
    expect(indexes.slice(0, 3)).toEqual(["2", "3", "4"]);
    expect(container.querySelector("tbody tr[data-row-spacer]")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("renders its first 40 rows while it cannot measure itself", () => {
    renderTable(1000);
    expect(rowNumbers()).toEqual(range(1, 40));
    expect(document.querySelectorAll("tbody tr[data-row-spacer]")).toHaveLength(1);
  });

  it("renders every row while the page is printed, and goes back to the window after", () => {
    stubLayout({ mode: "bounded", scroll: 0 }, 150);
    renderTable(150);
    expect(rowNumbers()).toHaveLength(30);
    act(() => {
      window.dispatchEvent(new Event("beforeprint"));
    });
    expect(rowNumbers()).toHaveLength(150);
    expect(document.querySelectorAll("tbody tr[data-row-spacer]")).toHaveLength(0);
    act(() => {
      window.dispatchEvent(new Event("afterprint"));
    });
    expect(rowNumbers()).toHaveLength(30);
  });

  it("renders every row to HTML on the server", () => {
    const html = renderToString(tableElement(150));
    expect(html.match(/data-row-id=/g)).toHaveLength(150);
    expect(html).not.toContain("data-row-spacer");
    expect(html).not.toContain("aria-rowcount");
  });

  it("hydrates the rows the server rendered, then renders the rows near the screen", async () => {
    stubLayout({ mode: "bounded", scroll: 0 }, 150);
    const element = tableElement(150);
    const container = document.createElement("div");
    container.innerHTML = renderToString(element);
    document.body.appendChild(container);
    const recoverable: unknown[] = [];
    const consoleErrors = vi.spyOn(console, "error").mockImplementation(() => {});
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(container, element, { onRecoverableError: (error) => recoverable.push(error) });
    });
    try {
      expect(recoverable).toEqual([]);
      expect(consoleErrors).not.toHaveBeenCalled();
      expect(rowNumbers(container)).toEqual(range(1, 30));
    } finally {
      act(() => root?.unmount());
      container.remove();
    }
  });

  it("renders every row of a table of 100 rows, as before", () => {
    stubLayout({ mode: "bounded", scroll: 0 }, 100);
    const { container } = renderTable(100);
    expect(rowNumbers()).toHaveLength(100);
    expect(document.querySelectorAll("tbody tr[data-row-spacer]")).toHaveLength(0);
    expect(container.querySelector("table")?.hasAttribute("aria-rowcount")).toBe(false);
  });

  it("renders every row of a table with a wrapping column, whose rows are not all as tall", () => {
    stubLayout({ mode: "bounded", scroll: 0 }, 150);
    renderTable(150, [{ key: "label", label: "Label", wrap: true }]);
    expect(rowNumbers()).toHaveLength(150);
  });

  it("renders every row of a table whose document turns windowing off", () => {
    stubLayout({ mode: "bounded", scroll: 0 }, 150);
    const consoleErrors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = renderTable(150, undefined, { windowing: false });
    expect(rowNumbers()).toHaveLength(150);
    expect(document.querySelectorAll("tbody tr[data-row-spacer]")).toHaveLength(0);
    expect(container.querySelector("table")?.hasAttribute("aria-rowcount")).toBe(false);
    // The prop is the table's own: it does not reach the DOM, where React would warn of it.
    expect(consoleErrors).not.toHaveBeenCalled();
  });

  it("windows a long table whose document sets windowing to true, as it does by default", () => {
    stubLayout({ mode: "bounded", scroll: 0 }, 150);
    renderTable(150, undefined, { windowing: true });
    expect(rowNumbers()).toHaveLength(30);
  });
});

describe("rowWindowFor", () => {
  it("takes the rows that meet the visible part and 10 more on each side, its edges on a multiple of 10", () => {
    // Rows 499 to 511 (from 0) meet offsets 24451 to 25051 of rows 49px apart.
    expect(rowWindowFor(1000, 24451, 25051, 49)).toEqual({ start: 480, end: 530 });
  });

  it("does not go past either end of the table", () => {
    expect(rowWindowFor(105, -49, 10000, 49)).toEqual({ start: 0, end: 105 });
  });

  it("takes the rows nearest the visible part when none meets it", () => {
    expect(rowWindowFor(1000, -49, -1281, 49)).toEqual({ start: 0, end: 10 });
    expect(rowWindowFor(1000, 49500, 49000, 49)).toEqual({ start: 990, end: 1000 });
  });

  it("keeps the window while the distance between rows is not known", () => {
    expect(rowWindowFor(1000, 0, 600, 0)).toBeUndefined();
    expect(rowWindowFor(1000, Number.NaN, 600, 49)).toBeUndefined();
  });
});
