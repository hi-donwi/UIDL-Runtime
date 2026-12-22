import { StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { createDocumentState } from "../../state/createDocumentState";
import { DataError } from "../../data/errors";
import type { DataAdapter, Query, QueryResult } from "../../data/types";
import type { UIDLDocument } from "../../types";

interface Subscribed {
  query: Query;
  push(data: unknown): void;
  fail(error: Error): void;
  ended: boolean;
}

/** An adapter whose fetches never answer, so that only its subscriptions write what a test reads. */
function streamingAdapter(onSubscribe?: (one: Subscribed) => void) {
  const subscribed: Subscribed[] = [];
  const subscribe = vi.fn((query: Query, push: (data: unknown) => void, fail?: (error: Error) => void) => {
    const one: Subscribed = { query, push, fail: (error) => fail?.(error), ended: false };
    subscribed.push(one);
    onSubscribe?.(one);
    return () => {
      one.ended = true;
    };
  });
  const adapter = { query: () => new Promise<QueryResult>(() => undefined), subscribe } as unknown as DataAdapter;
  return { adapter, subscribe, subscribed };
}

/** Three sources: one reads the state, one reads the session, one reads neither. */
function salesDocument(): UIDLDocument {
  return {
    version: "1.0.0",
    id: "sales",
    name: "Sales",
    dataSources: {
      invoices: { $query: { collection: "SalesInvoice", filters: [{ field: "status", op: "eq", value: { $bind: "state.statusFilter" } }] } },
      customers: { $query: { collection: "Customer", filters: [{ field: "outlet", op: "eq", value: { $bind: "session.outlet" } }] } },
      products: { $query: { collection: "Product" } },
    },
    root: { id: "page", type: "Column", children: [] },
  };
}

function page(rows: Array<Record<string, unknown>>): QueryResult {
  return { rows, total: rows.length, page: 1, pageSize: 20 };
}

function mount(adapter: DataAdapter) {
  const store = createDocumentState({ statusFilter: "Overdue" }).getState();
  const document = salesDocument();
  const screen = (session: Record<string, unknown>, dataSources = document.dataSources) => (
    <UIDocumentRenderer document={document} stateStore={store} session={session} dataSources={dataSources} dataAdapter={adapter} />
  );
  const view = render(screen({ outlet: "Jakarta" }));
  return {
    store,
    document,
    unmount: view.unmount,
    rerender: (session: Record<string, unknown>, dataSources?: Record<string, unknown>) => view.rerender(screen(session, dataSources)),
  };
}

describe("UIDocumentRenderer · what it subscribes to", () => {
  it("subscribes with the resolved query of each source, as it fetches", () => {
    const { adapter, subscribed } = streamingAdapter();

    mount(adapter);

    expect(subscribed.map((one) => one.query)).toEqual([
      { collection: "SalesInvoice", filters: [{ field: "status", op: "eq", value: "Overdue" }] },
      { collection: "Customer", filters: [{ field: "outlet", op: "eq", value: "Jakarta" }] },
      { collection: "Product" },
    ]);
  });

  it("subscribes again when the state its query reads changes, and leaves the other sources alone", () => {
    const { adapter, subscribed } = streamingAdapter();
    const { store } = mount(adapter);

    act(() => store.setState("statusFilter", "Paid"));
    act(() => store.setState("unrelated", 1));

    expect(subscribed.map((one) => one.query.collection)).toEqual(["SalesInvoice", "Customer", "Product", "SalesInvoice"]);
    expect(subscribed[3].query.filters).toEqual([{ field: "status", op: "eq", value: "Paid" }]);
    expect(subscribed.map((one) => one.ended)).toEqual([true, false, false, false]);
  });

  it("keeps its subscriptions for a new session or data sources object that holds the same", () => {
    const { adapter, subscribed } = streamingAdapter();
    const { document, rerender } = mount(adapter);

    rerender({ outlet: "Jakarta" }, { ...document.dataSources });

    expect(subscribed.map((one) => one.ended)).toEqual([false, false, false]);
  });

  it("subscribes again only for the source that reads what changed in the session", () => {
    const { adapter, subscribed } = streamingAdapter();
    const { rerender } = mount(adapter);

    rerender({ outlet: "Bandung" });

    expect(subscribed.map((one) => one.query.collection)).toEqual(["SalesInvoice", "Customer", "Product", "Customer"]);
    expect(subscribed[3].query.filters).toEqual([{ field: "outlet", op: "eq", value: "Bandung" }]);
    expect(subscribed.map((one) => one.ended)).toEqual([false, true, false, false]);
  });

  it("ends the subscription of a source that is gone, and every one when it unmounts", () => {
    const { adapter, subscribed } = streamingAdapter();
    const { document, rerender, unmount } = mount(adapter);

    rerender({ outlet: "Jakarta" }, { invoices: document.dataSources?.invoices, customers: document.dataSources?.customers });
    expect(subscribed.map((one) => one.ended)).toEqual([false, false, true]);

    unmount();
    expect(subscribed.map((one) => one.ended)).toEqual([true, true, true]);
  });

  it("holds one subscription for each source under StrictMode, which mounts twice", () => {
    const { adapter, subscribed } = streamingAdapter();
    const document = salesDocument();

    render(
      <StrictMode>
        <UIDocumentRenderer document={document} dataAdapter={adapter} />
      </StrictMode>,
    );

    expect(subscribed.filter((one) => !one.ended).map((one) => one.query.collection)).toEqual(["SalesInvoice", "Customer", "Product"]);
  });

  it("holds one subscription for each source when the adapter pushes while it is subscribed to", () => {
    const { adapter, subscribed } = streamingAdapter((one) => one.push(page([{ id: one.query.collection }])));

    const { store } = mount(adapter);

    expect(subscribed.map((one) => one.query.collection)).toEqual(["SalesInvoice", "Customer", "Product"]);
    expect(store.getValue("$data.products.rows")).toEqual([{ id: "Product" }]);
  });

  it("ends a subscription that its own first message replaces", () => {
    const { adapter, subscribed } = streamingAdapter((one) => {
      if (one.query.collection === "Feed") one.push(page([{ next: "B" }]));
    });
    const store = createDocumentState({}).getState();
    const document: UIDLDocument = {
      ...salesDocument(),
      dataSources: {
        feed: { $query: { collection: "Feed", filters: [{ field: "after", op: "eq", value: { $bind: "state.$data.feed.rows.0.next" } }] } },
      },
    };

    render(<UIDocumentRenderer document={document} stateStore={store} dataAdapter={adapter} />);

    expect(subscribed.map((one) => one.query.filters?.[0].value)).toEqual([undefined, "B"]);
    expect(subscribed.map((one) => one.ended)).toEqual([true, false]);
  });
});

describe("UIDocumentRenderer · what a subscription writes", () => {
  it.each<[string, unknown, Record<string, unknown>]>([
    ["a query result", page([{ id: "SINV-001" }]), { status: "success", rows: [{ id: "SINV-001" }], total: 1, error: null }],
    ["a list of rows", [{ id: "SINV-001" }, { id: "SINV-002" }], { status: "success", rows: [{ id: "SINV-001" }, { id: "SINV-002" }], total: 2, error: null }],
    ["any other value", { temperature: 21 }, { status: "success", data: { temperature: 21 }, error: null }],
  ])("writes %s in one write of the store", (_shape, message, envelope) => {
    const { adapter, subscribed } = streamingAdapter();
    const { store } = mount(adapter);
    const seen: unknown[] = [];
    store.subscribe(() => seen.push(store.getValue("$data.invoices")));

    act(() => subscribed[0].push(message));

    expect(seen).toEqual([envelope]);
  });

  it("drops what a replaced subscription still delivers", () => {
    const { adapter, subscribed } = streamingAdapter();
    const { store } = mount(adapter);
    act(() => store.setState("statusFilter", "Paid"));

    act(() => subscribed[3].push(page([{ id: "SINV-paid" }])));
    act(() => subscribed[0].push(page([{ id: "SINV-overdue" }])));
    act(() => subscribed[0].fail(new Error("closed")));

    expect(store.getValue("$data.invoices")).toMatchObject({ status: "success", rows: [{ id: "SINV-paid" }], error: null });
  });

  it.each<[string, Error, { code: string; message: string }]>([
    ["an error", new Error("the socket closed"), { code: "server", message: "the socket closed" }],
    ["a DataError", new DataError("Sign in again", "forbidden"), { code: "forbidden", message: "Sign in again" }],
    ["another package's DataError", Object.assign(new Error("Slow down"), { name: "DataError", code: "rate_limited" }), { code: "rate_limited", message: "Slow down" }],
    ["an error with a code of its own", Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }), { code: "server", message: "read ECONNRESET" }],
  ])("writes %s it is told about as the error of the source, and keeps the rows", (_kind, error, written) => {
    const { adapter, subscribed } = streamingAdapter();
    const { store } = mount(adapter);
    act(() => subscribed[0].push(page([{ id: "SINV-001" }])));

    act(() => subscribed[0].fail(error));
    expect(store.getValue("$data.invoices")).toEqual({ status: "error", rows: [{ id: "SINV-001" }], total: 1, error: written });

    act(() => subscribed[0].push(page([])));
    expect(store.getValue("$data.invoices")).toEqual({ status: "success", rows: [], total: 0, error: null });
  });

  it("writes what the adapter throws as the error of that source, and asks again only for another query", () => {
    const { adapter, subscribe } = streamingAdapter((one) => {
      if (one.query.collection === "SalesInvoice") throw new Error("no stream for this query");
    });
    const { store } = mount(adapter);

    expect(store.getValue("$data.invoices")).toMatchObject({ status: "error", error: { code: "server", message: "no stream for this query" } });
    expect(store.getValue("$data.products.error")).toBeUndefined();

    act(() => store.setState("unrelated", 1));
    expect(subscribe.mock.calls.map(([query]) => query.collection)).toEqual(["SalesInvoice", "Customer", "Product"]);
    act(() => store.setState("statusFilter", "Paid"));
    expect(subscribe).toHaveBeenCalledTimes(4);
  });
});
