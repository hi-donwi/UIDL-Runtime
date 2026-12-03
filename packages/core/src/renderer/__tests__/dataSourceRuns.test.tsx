import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { createDocumentState } from "../../state/createDocumentState";
import type { DataAdapter, Query, QueryResult } from "../../data/types";
import type { UIDLDocument } from "../../types";

interface Asked {
  query: Query;
  signal?: AbortSignal;
  answer(rows: Array<Record<string, unknown>>): void;
}

/** Answers each query when the test says so, in any order, and whether it was aborted or not. */
function adapterAnsweredByHand() {
  const asked: Asked[] = [];
  const query = vi.fn(
    (sent: Query, signal?: AbortSignal) =>
      new Promise<QueryResult>((resolve) => {
        asked.push({ query: sent, signal, answer: (rows) => resolve({ rows, total: rows.length, page: 1, pageSize: 50 }) });
      }),
  );
  return { adapter: { query } as unknown as DataAdapter, asked };
}

function invoicesWithRefresh(): UIDLDocument {
  return {
    version: "1.0.0",
    id: "invoices",
    name: "Invoices",
    dataSources: { invoices: { $query: { collection: "SalesInvoice" } } },
    root: {
      id: "page",
      type: "Column",
      children: [{ id: "refresh", type: "Button", props: { label: "Refresh" }, events: { onClick: [{ query: { target: "invoices" } }] } }],
    },
  };
}

/**
 * The renderer runs a source when its query changes, and a `query` action runs it when somebody
 * asks. Both write `$data.<name>` of the same store, and only the latest run of a source does.
 */
describe("UIDocumentRenderer · the runs of a data source", () => {
  it("keeps the rows of a query action when the fetch of the renderer before it answers last", async () => {
    const { adapter, asked } = adapterAnsweredByHand();
    const store = createDocumentState({}).getState();

    render(<UIDocumentRenderer document={invoicesWithRefresh()} stateStore={store} dataAdapter={adapter} />);
    expect(asked).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(asked).toHaveLength(2);
    await act(async () => asked[1].answer([{ id: "SINV-new" }]));
    await act(async () => asked[0].answer([{ id: "SINV-old" }]));

    expect(store.getValue("$data.invoices.status")).toBe("success");
    expect(store.getValue("$data.invoices.rows")).toEqual([{ id: "SINV-new" }]);
  });
});
