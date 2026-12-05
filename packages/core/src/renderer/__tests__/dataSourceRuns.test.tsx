import { useSyncExternalStore } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { createDocumentState } from "../../state/createDocumentState";
import { createInMemoryAdapter } from "../../data/adapters/inMemory";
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

/** Three sources: one reads the state, one reads the session, one reads neither. */
function salesDocument(): UIDLDocument {
  return {
    version: "1.0.0",
    id: "sales",
    name: "Sales",
    state: { statusFilter: "Overdue" },
    dataSources: {
      invoices: { $query: { collection: "SalesInvoice", filters: [{ field: "status", op: "eq", value: { $bind: "state.statusFilter" } }] } },
      customers: { $query: { collection: "Customer", filters: [{ field: "outlet", op: "eq", value: { $bind: "session.outlet" } }] } },
      products: { $query: { collection: "Product" } },
    },
    root: { id: "page", type: "Column", children: [] },
  };
}

function collectionsAsked(asked: Asked[]): string[] {
  return asked.map((one) => one.query.collection);
}

/**
 * `queries.md`: the renderer runs a source again when its resolved query changes. A new
 * adapter, a new store and a new `dataRefreshToken` run every source again.
 */
describe("UIDocumentRenderer · which sources it fetches again", () => {
  it("fetches again only the source whose query changed, and leaves the requests of the others running", async () => {
    const { adapter, asked } = adapterAnsweredByHand();
    const store = createDocumentState({ statusFilter: "Overdue" }).getState();
    render(<UIDocumentRenderer document={salesDocument()} stateStore={store} session={{ outlet: "Jakarta" }} dataAdapter={adapter} />);
    expect(collectionsAsked(asked)).toEqual(["SalesInvoice", "Customer", "Product"]);

    act(() => store.setState("statusFilter", "Paid"));

    expect(collectionsAsked(asked)).toEqual(["SalesInvoice", "Customer", "Product", "SalesInvoice"]);
    expect(asked.map((one) => one.signal?.aborted)).toEqual([true, false, false, false]);
    await act(async () => asked.forEach((one) => one.answer([{ id: one.query.collection }])));
    expect(store.getValue("$data.customers.rows")).toEqual([{ id: "Customer" }]);
    expect(store.getValue("$data.products.rows")).toEqual([{ id: "Product" }]);
  });

  it("fetches nothing again for a new session object or data sources object that holds the same", () => {
    const { adapter, asked } = adapterAnsweredByHand();
    const store = createDocumentState({ statusFilter: "Overdue" }).getState();
    const document = salesDocument();
    const view = render(
      <UIDocumentRenderer document={document} stateStore={store} session={{ outlet: "Jakarta" }} dataSources={{ ...document.dataSources }} dataAdapter={adapter} />,
    );

    view.rerender(
      <UIDocumentRenderer document={document} stateStore={store} session={{ outlet: "Jakarta" }} dataSources={{ ...document.dataSources }} dataAdapter={adapter} />,
    );

    expect(collectionsAsked(asked)).toEqual(["SalesInvoice", "Customer", "Product"]);
    expect(asked.map((one) => one.signal?.aborted)).toEqual([false, false, false]);
  });

  it("fetches again only the source that reads the session when the session changes", () => {
    const { adapter, asked } = adapterAnsweredByHand();
    const store = createDocumentState({ statusFilter: "Overdue" }).getState();
    const document = salesDocument();
    const view = render(<UIDocumentRenderer document={document} stateStore={store} session={{ outlet: "Jakarta" }} dataAdapter={adapter} />);

    view.rerender(<UIDocumentRenderer document={document} stateStore={store} session={{ outlet: "Bandung" }} dataAdapter={adapter} />);

    expect(collectionsAsked(asked)).toEqual(["SalesInvoice", "Customer", "Product", "Customer"]);
    expect(asked[3].query.filters).toEqual([{ field: "outlet", op: "eq", value: "Bandung" }]);
    expect(asked.map((one) => one.signal?.aborted)).toEqual([false, true, false, false]);
  });

  it("settles when its host renders on every write and passes a new session object each time", async () => {
    const adapter = createInMemoryAdapter({ seed: { SalesInvoice: [{ id: "SINV-001", status: "Overdue" }], Customer: [], Product: [] }, latencyMs: 5 });
    const query = vi.spyOn(adapter, "query");
    const store = createDocumentState({ statusFilter: "Overdue" }).getState();
    const document = salesDocument();
    const sameSession = { outlet: "Jakarta" };
    let renders = 0;

    function Host() {
      useSyncExternalStore(store.subscribe, () => store.getValue());
      renders += 1;
      // `session={{ ... }}` written in place gives a new object on every render. After 30 renders
      // the host passes one object, so that a renderer that fetches on every render still stops.
      const session = renders <= 30 ? { outlet: "Jakarta" } : sameSession;
      return <UIDocumentRenderer document={document} stateStore={store} session={session} dataAdapter={adapter} />;
    }

    render(<Host />);
    await waitFor(() => expect(store.getValue("$data.products.status")).toBe("success"));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

    expect(query).toHaveBeenCalledTimes(3);
    expect(store.getValue("$data.invoices.rows")).toEqual([{ id: "SINV-001", status: "Overdue" }]);
  });

  it("fetches every source again for another adapter", () => {
    const first = adapterAnsweredByHand();
    const second = adapterAnsweredByHand();
    const store = createDocumentState({ statusFilter: "Overdue" }).getState();
    const document = salesDocument();
    const session = { outlet: "Jakarta" };
    const view = render(<UIDocumentRenderer document={document} stateStore={store} session={session} dataAdapter={first.adapter} />);

    view.rerender(<UIDocumentRenderer document={document} stateStore={store} session={session} dataAdapter={second.adapter} />);

    expect(collectionsAsked(second.asked)).toEqual(["SalesInvoice", "Customer", "Product"]);
    expect(first.asked.map((one) => one.signal?.aborted)).toEqual([true, true, true]);
  });
});
