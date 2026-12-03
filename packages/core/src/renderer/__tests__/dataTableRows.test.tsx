import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { createDocumentState } from "../../state/createDocumentState";
import type { UIDLDocument } from "../../types";

/**
 * The rows of a DataTable: each one keeps an identity of its own. The rows are those of a
 * `$query` source, held in the state as a host's query would leave them.
 */
function tableDocument(columns: Array<Record<string, unknown>>): UIDLDocument {
  return {
    version: "1.0.0",
    id: "rows-doc",
    name: "Rows",
    dataSources: { invoices: { $query: { collection: "Invoice" } } },
    root: { id: "table", type: "DataTable", props: { dataSource: "invoices", columns } },
  } as UIDLDocument;
}

function renderTable(rows: Array<Record<string, unknown>>) {
  const store = createDocumentState({ $data: { invoices: { rows } } }).getState();
  render(<UIDocumentRenderer document={tableDocument([{ key: "label", label: "Label" }])} stateStore={store} />);
  return store;
}

function duplicateKeyWarnings(spy: ReturnType<typeof vi.spyOn>): unknown[][] {
  return spy.mock.calls.filter((call: unknown[]) => String(call[0]).includes("same key"));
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
    const labels = Array.from(document.querySelectorAll("tbody tr[data-row-id] td")).map((cell) => cell.textContent);
    expect(labels).toEqual(["second", "third"]);
  });
});
