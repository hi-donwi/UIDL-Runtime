import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { createDocumentState } from "../../state/createDocumentState";
import { formatCellValue } from "../../utils/listCell";
import type { UIDLDocument } from "../../types";

// Counts the cells a table formats, which is what a row does when it renders.
vi.mock("../../utils/listCell", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../utils/listCell")>();
  return { ...actual, formatCellValue: vi.fn(actual.formatCellValue) };
});

/**
 * The rows of a DataTable: each one keeps an identity of its own and renders again only when
 * it changes. The rows are those of a `$query` source, held in the state as a host's query
 * would leave them.
 */
function tableDocument(columns: Array<Record<string, unknown>>, props: Record<string, unknown>): UIDLDocument {
  return {
    version: "1.0.0",
    id: "rows-doc",
    name: "Rows",
    dataSources: { invoices: { $query: { collection: "Invoice" } } },
    root: { id: "table", type: "DataTable", props: { dataSource: "invoices", columns, ...props } },
  } as UIDLDocument;
}

const LABEL_COLUMN = [{ key: "label", label: "Label" }];

function renderTable(
  rows: Array<Record<string, unknown>>,
  { columns = LABEL_COLUMN, props = {}, state = {} }: {
    columns?: Array<Record<string, unknown>>;
    props?: Record<string, unknown>;
    state?: Record<string, unknown>;
  } = {},
) {
  const store = createDocumentState({ ...state, $data: { invoices: { rows } } }).getState();
  render(<UIDocumentRenderer document={tableDocument(columns, props)} stateStore={store} />);
  return store;
}

function duplicateKeyWarnings(spy: ReturnType<typeof vi.spyOn>): unknown[][] {
  return spy.mock.calls.filter((call: unknown[]) => String(call[0]).includes("same key"));
}

function cellTexts(column: number): Array<string | null> {
  return Array.from(document.querySelectorAll("tbody tr[data-row-id]")).map(
    (row) => row.querySelectorAll("td")[column]?.textContent ?? null,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DataTable row keys", () => {
  it("gives two rows with the same id a key each", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderTable([
      { id: "SO-1", label: "first" },
      { id: "SO-1", label: "second" },
    ]);
    expect(duplicateKeyWarnings(errors)).toEqual([]);
    expect(screen.getByText("first")).toBeTruthy();
    expect(screen.getByText("second")).toBeTruthy();
  });

  it("does not let the position of a row without an id take the key of another row's id", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderTable([
      { id: "1", label: "has id 1" },
      { label: "second row, no id" },
    ]);
    expect(duplicateKeyWarnings(errors)).toEqual([]);
    expect(screen.getByText("has id 1")).toBeTruthy();
    expect(screen.getByText("second row, no id")).toBeTruthy();
  });

  it("shows the right rows after a row with a repeated id is removed", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const store = renderTable([
      { id: "SO-1", label: "first" },
      { id: "SO-1", label: "second" },
      { id: "SO-2", label: "third" },
    ]);
    act(() => {
      store.setState("$data.invoices.rows", [
        { id: "SO-1", label: "second" },
        { id: "SO-2", label: "third" },
      ]);
    });
    expect(cellTexts(0)).toEqual(["second", "third"]);
  });
});

describe("DataTable rows render again only when they change", () => {
  const invoices = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: `INV-${i}`, label: `row ${i}`, status: "Paid", amount: 1000 + i }));
  const amountColumns = [
    { key: "label", label: "Label" },
    { key: "amount", label: "Amount", format: "currency" },
  ];

  it("formats only the cells of the row that a write changes", () => {
    const store = renderTable(invoices(30), { columns: amountColumns, props: { currency: "IDR", locale: "id-ID" } });
    vi.mocked(formatCellValue).mockClear();
    act(() => {
      store.setState("$data.invoices.rows.3.label", "changed");
    });
    expect(cellTexts(0)[3]).toBe("changed");
    // One row of two columns.
    expect(vi.mocked(formatCellValue)).toHaveBeenCalledTimes(2);
  });

  it("formats every row again when the locale the table is bound to changes", () => {
    const store = renderTable(invoices(3), {
      columns: amountColumns,
      props: { currency: "IDR", locale: { $bind: "state.locale" } },
      state: { locale: "id-ID" },
    });
    const before = cellTexts(1);
    act(() => {
      store.setState("locale", "en-US");
    });
    const after = cellTexts(1);
    expect(after).toHaveLength(3);
    after.forEach((text, index) => {
      expect(text).not.toBe(before[index]);
      expect(text).toMatch(/IDR\s?1,00\d/);
    });
  });

  it("shows a row action that a write to its row makes visible", () => {
    const store = renderTable(invoices(5), {
      props: {
        rowActions: [{ label: "Pay", event: "onPay", visibleWhen: { "==": [{ path: "data.row.status" }, "Unpaid"] } }],
      },
    });
    expect(screen.queryAllByRole("button", { name: "Pay" })).toHaveLength(0);
    act(() => {
      store.setState("$data.invoices.rows.2.status", "Unpaid");
    });
    const pay = screen.getAllByRole("button", { name: "Pay" });
    expect(pay).toHaveLength(1);
    expect(pay[0].closest("tr")?.getAttribute("data-row-id")).toBe("INV-2");
  });
});

describe("attributes the stylesheet reads", () => {
  it("marks a cell with nothing to show", () => {
    renderTable([{ id: "1", label: "" }, { id: "2", label: "Named" }]);
    expect(document.querySelectorAll("td[data-empty]")).toHaveLength(1);
  });

  it("tells the pager how many pages there are and when there are no items", () => {
    renderTable([{ id: "1", label: "Named" }], { props: { pageSize: 20 } });
    const pager = document.querySelector("nav.uidl-pagination");
    expect(pager?.getAttribute("data-pages")).toBe("1");
    expect(pager?.hasAttribute("data-empty")).toBe(false);
  });
});

describe("column shares", () => {
  const widths = (columns: Array<Record<string, unknown>>) => {
    renderTable([{ id: "1", label: "Named", state: "Open" }], { columns: columns as never });
    return [...document.querySelectorAll("col")].slice(-2).map((col) => col.style.width);
  };

  it("gives a status column two thirds of the share of a text column", () => {
    expect(widths([{ key: "label", label: "Label" }, { key: "state", label: "State", format: "status" }])[1]).toBe("40%");
  });

  it("leaves a table that declares a width as it was", () => {
    expect(widths([{ key: "label", label: "Label", width: "12rem" }, { key: "state", label: "State", format: "status" }])).toEqual(["12rem", ""]);
  });
});
