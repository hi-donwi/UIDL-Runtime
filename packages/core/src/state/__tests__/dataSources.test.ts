import { describe, expect, it, vi } from "vitest";
import { createDocumentState } from "../createDocumentState";
import { isQueryDataSource, resolveQueryDescriptor, runDataSources, serializeResolvedQueries } from "../dataSources";
import { createHttpAdapter } from "../../data/adapters/http";
import { createInMemoryAdapter } from "../../data/adapters/inMemory";
import { DataError } from "../../data/errors";
import type { DataAdapter, Query, QueryResult } from "../../data/types";

function seedInvoices() {
  return {
    SalesInvoice: [
      { id: "SINV-001", status: "Overdue", total: 1000 },
      { id: "SINV-002", status: "Unpaid", total: 2000 },
      { id: "SINV-003", status: "Paid", total: 500 },
    ],
  };
}

describe("isQueryDataSource", () => {
  it("recognizes a $query descriptor and rejects arrays / plain objects", () => {
    expect(isQueryDataSource({ $query: { collection: "X" } })).toBe(true);
    expect(isQueryDataSource([1, 2, 3])).toBe(false);
    expect(isQueryDataSource({ collection: "X" })).toBe(false);
    expect(isQueryDataSource(null)).toBe(false);
  });
});

describe("resolveQueryDescriptor", () => {
  it("passes literal filter values through untouched", () => {
    const query = resolveQueryDescriptor(
      { $query: { collection: "SalesInvoice", filters: [{ field: "status", op: "eq", value: "Paid" }] } },
      {},
    );
    expect(query).toEqual({ collection: "SalesInvoice", filters: [{ field: "status", op: "eq", value: "Paid" }] });
  });

  it("resolves $bind against state and session", () => {
    const query = resolveQueryDescriptor(
      {
        $query: {
          collection: "SalesInvoice",
          filters: [{ field: "outlet", op: "eq", value: { $bind: "session.outlet" } }],
          page: { number: { $bind: "state.page" }, size: 20 },
        },
      },
      { state: { page: 3 }, session: { outlet: "Jakarta" } },
    );
    expect(query.page).toEqual({ number: 3, size: 20 });
    expect(query.filters?.[0].value).toBe("Jakarta");
  });

  it("resolves an unreachable $bind path to undefined rather than throwing", () => {
    const query = resolveQueryDescriptor(
      { $query: { collection: "X", search: { $bind: "state.nonexistent.path" } } },
      { state: {} },
    );
    expect(query.search).toBeUndefined();
  });
});

describe("runDataSources", () => {
  it("writes loading then success with rows/total, leaving inline arrays untouched", async () => {
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    const store = createDocumentState({}).getState();
    const statuses: unknown[] = [];
    store.subscribe(() => statuses.push(store.getValue("$data.invoices.status")));

    await runDataSources(
      { invoices: { $query: { collection: "SalesInvoice" } }, chart: [{ label: "W1", value: 1 }] },
      { adapter, stateStore: store },
    );

    expect(statuses).toContain("loading");
    expect(store.getValue("$data.invoices.status")).toBe("success");
    expect(store.getValue("$data.invoices.total")).toBe(3);
    expect((store.getValue("$data.invoices.rows") as unknown[]).length).toBe(3);
    expect(store.getValue("$data.invoices.error")).toBeNull();
  });

  it("writes error with a DataError code when the adapter rejects", async () => {
    const adapter = createInMemoryAdapter({ seed: seedInvoices(), failureRate: 1 });
    const store = createDocumentState({}).getState();

    await runDataSources({ invoices: { $query: { collection: "SalesInvoice" } } }, { adapter, stateStore: store });

    expect(store.getValue("$data.invoices.status")).toBe("error");
    expect(store.getValue("$data.invoices.error")).toMatchObject({ code: "server" });
  });

  it("normalizes a non-DataError throw to a server DataError", async () => {
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    vi.spyOn(adapter, "query").mockRejectedValueOnce(new TypeError("boom"));
    const store = createDocumentState({}).getState();

    await runDataSources({ invoices: { $query: { collection: "SalesInvoice" } } }, { adapter, stateStore: store });

    expect(store.getValue("$data.invoices.status")).toBe("error");
    expect((store.getValue("$data.invoices.error") as { code: string }).code).toBe("server");
  });

  it("skips a source named after a prototype key instead of writing through it", async () => {
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    const query = vi.spyOn(adapter, "query");
    const store = createDocumentState({}).getState();
    // JSON.parse is how a document arrives, and it keeps "__proto__" as an ordinary own key.
    const dataSources = JSON.parse(
      '{"__proto__": {"$query": {"collection": "SalesInvoice"}}, "invoices": {"$query": {"collection": "SalesInvoice"}}}',
    ) as Record<string, unknown>;
    const objectPrototype = Object.prototype as Record<string, unknown>;

    try {
      await runDataSources(dataSources, { adapter, stateStore: store });

      expect(({} as Record<string, unknown>).status).toBeUndefined();
    } finally {
      for (const key of ["status", "rows", "total", "error"]) delete objectPrototype[key];
    }

    expect(query).toHaveBeenCalledTimes(1);
    expect(store.getValue("$data.invoices.status")).toBe("success");
  });

  it("does nothing when there are no $query entries", async () => {
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    const store = createDocumentState({}).getState();
    const spy = vi.spyOn(adapter, "query");

    await runDataSources({ chart: [1, 2, 3] }, { adapter, stateStore: store });

    expect(spy).not.toHaveBeenCalled();
  });

  it("resolves $bind filters against live state at call time", async () => {
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    const store = createDocumentState({ statusFilter: "Paid" }).getState();

    await runDataSources(
      {
        invoices: {
          $query: { collection: "SalesInvoice", filters: [{ field: "status", op: "eq", value: { $bind: "state.statusFilter" } }] },
        },
      },
      { adapter, stateStore: store },
    );

    const rows = store.getValue("$data.invoices.rows") as Array<{ id: string }>;
    expect(rows.map((r) => r.id)).toEqual(["SINV-003"]);
  });

  it("propagates DataError instances through directly (not double-wrapped)", async () => {
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    vi.spyOn(adapter, "query").mockRejectedValueOnce(new DataError("nope", "forbidden"));
    const store = createDocumentState({}).getState();

    await runDataSources({ invoices: { $query: { collection: "SalesInvoice" } } }, { adapter, stateStore: store });

    expect(store.getValue("$data.invoices.error")).toEqual({ code: "forbidden", message: "nope" });
  });

  it("keeps the code of a DataError that is another package's class of that name", async () => {
    // What a bridge that does not import the runtime throws: the same shape, not the same class.
    class ForeignDataError extends Error {
      constructor(message: string, readonly code: string) {
        super(message);
        this.name = "DataError";
      }
    }
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    vi.spyOn(adapter, "query").mockRejectedValueOnce(new ForeignDataError("Not allowed", "forbidden"));
    const store = createDocumentState({}).getState();

    await runDataSources({ invoices: { $query: { collection: "SalesInvoice" } } }, { adapter, stateStore: store });

    expect(store.getValue("$data.invoices.error")).toEqual({ code: "forbidden", message: "Not allowed" });
  });

  it("writes an error whose code is not one of DataErrorCode as a server error, with its name in the message", async () => {
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    const refused = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:8787"), { code: "ECONNREFUSED" });
    vi.spyOn(adapter, "query").mockRejectedValueOnce(refused);
    const store = createDocumentState({}).getState();

    await runDataSources({ invoices: { $query: { collection: "SalesInvoice" } } }, { adapter, stateStore: store });

    expect(store.getValue("$data.invoices.error")).toEqual({ code: "server", message: "Error: connect ECONNREFUSED 127.0.0.1:8787" });
  });
});

/**
 * One source, one writer at a time: a newer run of a source replaces the run before it, and a
 * run its caller aborts is not a failure. The runs of a source are matched by the store they
 * write into, whoever starts them.
 */
describe("runDataSources · the latest run of a source", () => {
  const invoices = { invoices: { $query: { collection: "SalesInvoice" } } };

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
    return { adapter: { query } as unknown as DataAdapter, query, asked };
  }

  /** A fetch that answers only when the request is aborted, the way a browser does. */
  const fetchThatWaits = ((_url: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    })) as typeof fetch;

  it("writes the answer of the newer run when the run it replaced answers last", async () => {
    const { adapter, asked } = adapterAnsweredByHand();
    const store = createDocumentState({}).getState();

    const first = runDataSources(invoices, { adapter, stateStore: store });
    const second = runDataSources(invoices, { adapter, stateStore: store });
    asked[1].answer([{ id: "SINV-new" }]);
    await second;
    asked[0].answer([{ id: "SINV-old" }]);
    await first;

    expect(store.getValue("$data.invoices.status")).toBe("success");
    expect(store.getValue("$data.invoices.rows")).toEqual([{ id: "SINV-new" }]);
  });

  it("aborts the request of the run it replaces", () => {
    const { adapter, asked } = adapterAnsweredByHand();
    const store = createDocumentState({}).getState();

    void runDataSources(invoices, { adapter, stateStore: store });
    void runDataSources(invoices, { adapter, stateStore: store });

    expect(asked).toHaveLength(2);
    expect(asked[0].signal?.aborted).toBe(true);
    expect(asked[1].signal?.aborted).toBe(false);
  });

  it("leaves alone a run of another source, and a run of the same source in another store", async () => {
    const { adapter, asked } = adapterAnsweredByHand();
    const store = createDocumentState({}).getState();
    const otherStore = createDocumentState({}).getState();
    const both = { ...invoices, customers: { $query: { collection: "Customer" } } };

    const runs = [
      runDataSources(both, { adapter, stateStore: store }, ["invoices"]),
      runDataSources(both, { adapter, stateStore: store }, ["customers"]),
      runDataSources(both, { adapter, stateStore: otherStore }, ["invoices"]),
    ];

    expect(asked.map((one) => one.signal?.aborted ?? false)).toEqual([false, false, false]);
    asked[0].answer([{ id: "SINV-001" }]);
    asked[1].answer([{ id: "CUST-001" }]);
    asked[2].answer([{ id: "SINV-002" }]);
    await Promise.all(runs);
    expect(store.getValue("$data.invoices.rows")).toEqual([{ id: "SINV-001" }]);
    expect(store.getValue("$data.customers.rows")).toEqual([{ id: "CUST-001" }]);
    expect(otherStore.getValue("$data.invoices.rows")).toEqual([{ id: "SINV-002" }]);
  });

  it.each([
    ["HttpAdapter, which rejects it with a DataError", () => createHttpAdapter({ baseUrl: "http://adapter.invalid/api", fetchImpl: fetchThatWaits, timeoutMs: 50 })],
    ["InMemoryAdapter, which rejects it with an AbortError", () => createInMemoryAdapter({ seed: seedInvoices(), latencyMs: 50 })],
  ])("writes nothing more for a run its caller aborts: %s", async (_adapterName, adapterOf) => {
    const store = createDocumentState({}).getState();
    const statuses: unknown[] = [];
    store.subscribe(() => statuses.push(store.getValue("$data.invoices.status")));
    const caller = new AbortController();

    const run = runDataSources(invoices, { adapter: adapterOf(), stateStore: store, signal: caller.signal });
    caller.abort();
    await run;

    expect(statuses).toEqual(["loading"]);
    expect(store.getValue("$data.invoices.error")).toBeUndefined();
  });

  it("writes an AbortError nobody asked for as a failure, so the source does not load forever", async () => {
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    vi.spyOn(adapter, "query").mockRejectedValueOnce(new DOMException("Aborted", "AbortError"));
    const store = createDocumentState({}).getState();

    await runDataSources(invoices, { adapter, stateStore: store });

    expect(store.getValue("$data.invoices.status")).toBe("error");
    expect(store.getValue("$data.invoices.error")).toMatchObject({ code: "server" });
  });

  it("runs nothing for a caller that has already aborted, and leaves the running run alone", async () => {
    const { adapter, query, asked } = adapterAnsweredByHand();
    const store = createDocumentState({}).getState();
    const gone = new AbortController();
    gone.abort();

    const running = runDataSources(invoices, { adapter, stateStore: store });
    const skipped = runDataSources(invoices, { adapter, stateStore: store, signal: gone.signal });

    expect(query).toHaveBeenCalledTimes(1);
    expect(asked[0].signal?.aborted ?? false).toBe(false);
    asked[0].answer([{ id: "SINV-001" }]);
    await Promise.all([running, skipped]);
    expect(store.getValue("$data.invoices.rows")).toEqual([{ id: "SINV-001" }]);
  });

  it("keeps no listener on the signal of its caller once the run has ended", async () => {
    const store = createDocumentState({}).getState();
    const caller = new AbortController();
    const added = vi.spyOn(caller.signal, "addEventListener");
    const removed = vi.spyOn(caller.signal, "removeEventListener");

    await runDataSources(invoices, { adapter: createInMemoryAdapter({ seed: seedInvoices(), latencyMs: 1 }), stateStore: store, signal: caller.signal });

    expect(store.getValue("$data.invoices.status")).toBe("success");
    expect(removed).toHaveBeenCalledTimes(added.mock.calls.length);
  });
});

describe("serializeResolvedQueries", () => {
  it("changes when a $bind input changes, and is stable when it doesn't", () => {
    const descriptor = { $query: { collection: "SalesInvoice", page: { number: { $bind: "state.page" } } } };
    const a = serializeResolvedQueries({ invoices: descriptor }, { state: { page: 1 } });
    const b = serializeResolvedQueries({ invoices: descriptor }, { state: { page: 1 } });
    const c = serializeResolvedQueries({ invoices: descriptor }, { state: { page: 2 } });

    expect(a.invoices).toBe(b.invoices);
    expect(a.invoices).not.toBe(c.invoices);
  });

  it("only includes $query entries, not inline arrays", () => {
    const result = serializeResolvedQueries({ invoices: { $query: { collection: "X" } }, chart: [1, 2] }, {});
    expect(Object.keys(result)).toEqual(["invoices"]);
  });
});
