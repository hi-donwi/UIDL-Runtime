import { describe, expect, it, vi } from "vitest";
import { ActionInterpreter } from "../interpreter";
import { createEventBus } from "../eventBus";
import { createDocumentState } from "../../state/createDocumentState";
import { runDataSources } from "../../state/dataSources";
import { createInMemoryAdapter } from "../../data";
import type { DataAdapter, QueryResult } from "../../data/types";
import type { QueryResponse } from "../../types/actions";

function seedInvoices() {
  return {
    SalesInvoice: [
      { id: "SINV-001", customer: "Andalan", status: "Overdue", total: 1000 },
      { id: "SINV-002", customer: "Sinar Jaya", status: "Unpaid", total: 2000 },
    ],
  };
}

function waitForQueryResponse(bus: ReturnType<typeof createEventBus>) {
  return new Promise<QueryResponse>((resolve) => {
    bus.on("query-response", (payload) => resolve(payload as QueryResponse));
  });
}

describe("ActionInterpreter - query", () => {
  it("re-runs the target $query source through the shared runner and updates $data.<target>", async () => {
    const store = createDocumentState({});
    const bus = createEventBus();
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    const interpreter = new ActionInterpreter({
      stateStore: store.getState(),
      eventBus: bus,
      dataSources: {
        invoices: { $query: { collection: "SalesInvoice" } },
      },
      dataAdapter: adapter,
    });

    const responsePromise = waitForQueryResponse(bus);
    interpreter.execute({ query: { target: "invoices" } });

    const response = await responsePromise;
    expect(response).toEqual({ success: true, target: "invoices" });
    const dataStore = store.getState().state as Record<string, unknown>;
    const invoices = ((dataStore.$data ?? {}) as Record<string, unknown>).invoices as Record<string, unknown>;
    expect(invoices).toMatchObject({
      status: "success",
      total: 2,
      error: null,
    });
    expect(invoices.rows).toHaveLength(2);
  });

  it("re-resolves $bind params against current state on each run", async () => {
    const store = createDocumentState({ filter: "Overdue" });
    const bus = createEventBus();
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    const interpreter = new ActionInterpreter({
      stateStore: store.getState(),
      eventBus: bus,
      dataSources: {
        invoices: {
          $query: {
            collection: "SalesInvoice",
            filters: [{ field: "status", op: "eq", value: { $bind: "state.filter" } }],
          },
        },
      },
      dataAdapter: adapter,
    });

    interpreter.execute({ query: { target: "invoices" } });
    await waitForQueryResponse(bus);

    const invoices2 = ((store.getState().state as Record<string, unknown>).$data ?? {}) as Record<string, unknown>;
    expect(invoices2.invoices).toMatchObject({
      rows: [
        { id: "SINV-001", customer: "Andalan", status: "Overdue", total: 1000 },
      ],
    });
  });

  it("is fail-closed without a dataAdapter: reports an error, never a silent no-op", async () => {
    const store = createDocumentState({});
    const bus = createEventBus();
    const interpreter = new ActionInterpreter({
      stateStore: store.getState(),
      eventBus: bus,
      dataSources: { invoices: { $query: { collection: "SalesInvoice" } } },
    });

    const responsePromise = waitForQueryResponse(bus);
    const snackbars: { message: string; duration: number }[] = [];
    bus.on("snackbar", (payload) => snackbars.push(payload as { message: string; duration: number }));

    interpreter.execute({ query: { target: "invoices" } });

    const response = await responsePromise;
    expect(response).toMatchObject({ success: false, target: "invoices" });
    expect(response.error).toContain("disabled by default");
    expect(snackbars[0]).toMatchObject({ duration: 5000 });
  });

  it("rejects a target that is not a declared $query source", async () => {
    const store = createDocumentState({});
    const bus = createEventBus();
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    const interpreter = new ActionInterpreter({
      stateStore: store.getState(),
      eventBus: bus,
      dataSources: { inline: [{ a: 1 }] },
      dataAdapter: adapter,
    });

    const responsePromise = waitForQueryResponse(bus);
    interpreter.execute({ query: { target: "inline" } });

    const response = await responsePromise;
    expect(response.success).toBe(false);
    expect(response.error).toContain('"inline"');
  });

  it("rejects a target named after a prototype key without reaching the adapter", async () => {
    const store = createDocumentState({});
    const bus = createEventBus();
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    const query = vi.spyOn(adapter, "query");
    const interpreter = new ActionInterpreter({
      stateStore: store.getState(),
      eventBus: bus,
      // JSON.parse is how a document arrives, and it keeps "__proto__" as an ordinary own key.
      dataSources: JSON.parse('{"__proto__": {"$query": {"collection": "SalesInvoice"}}}') as Record<string, unknown>,
      dataAdapter: adapter,
    });

    const responsePromise = waitForQueryResponse(bus);
    interpreter.execute({ query: { target: "__proto__" } });

    const response = await responsePromise;
    expect(response.success).toBe(false);
    expect(response.error).toContain("is not a declared $query data source");
    expect(query).not.toHaveBeenCalled();
  });

  it("chains onSuccess after the target resolves", async () => {
    const store = createDocumentState({});
    const bus = createEventBus();
    const adapter = createInMemoryAdapter({ seed: seedInvoices() });
    const interpreter = new ActionInterpreter({
      stateStore: store.getState(),
      eventBus: bus,
      dataSources: { invoices: { $query: { collection: "SalesInvoice" } } },
      dataAdapter: adapter,
    });

    interpreter.execute({
      query: {
        target: "invoices",
        onSuccess: { setState: { path: "refreshed", value: true } },
      },
    });
    await waitForQueryResponse(bus);

    expect(store.getState().state.refreshed).toBe(true);
  });
});

/**
 * A newer run of the source replaces the run of a `query` action: the renderer's, when the
 * query changes, or another action's. The action then answers as the newer run ends.
 */
describe("ActionInterpreter - query, when a newer run of the source replaces its run", () => {
  const dataSources = { invoices: { $query: { collection: "SalesInvoice" } } };

  /** Answers each query when the test says so, in any order, and whether it was aborted or not. */
  function adapterAnsweredByHand() {
    const asked: Array<{ answer(rows: Array<Record<string, unknown>>): void }> = [];
    const query = vi.fn(
      () =>
        new Promise<QueryResult>((resolve) => {
          asked.push({ answer: (rows) => resolve({ rows, total: rows.length, page: 1, pageSize: 50 }) });
        }),
    );
    return { adapter: { query } as unknown as DataAdapter, asked };
  }

  function start(adapter: DataAdapter) {
    const store = createDocumentState({}).getState();
    const bus = createEventBus();
    const responses: QueryResponse[] = [];
    const snackbars: unknown[] = [];
    bus.on("query-response", (payload) => responses.push(payload as QueryResponse));
    bus.on("snackbar", (payload) => snackbars.push(payload));
    const interpreter = new ActionInterpreter({ stateStore: store, eventBus: bus, dataSources, dataAdapter: adapter });
    return { store, interpreter, responses, snackbars };
  }

  it("answers with the newer run, and its rows stay when its own request answers last", async () => {
    const { adapter, asked } = adapterAnsweredByHand();
    const { store, interpreter, responses } = start(adapter);

    interpreter.execute({ query: { target: "invoices" } });
    interpreter.execute({ query: { target: "invoices" } });
    asked[1].answer([{ id: "SINV-new" }]);
    asked[0].answer([{ id: "SINV-old" }]);
    await vi.waitFor(() => expect(responses).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(responses).toEqual([
      { success: true, target: "invoices" },
      { success: true, target: "invoices" },
    ]);
    expect(store.getValue("$data.invoices.rows")).toEqual([{ id: "SINV-new" }]);
  });

  it("answers nothing when the run that replaced its run is cancelled", async () => {
    const { adapter, asked } = adapterAnsweredByHand();
    const { store, interpreter, responses, snackbars } = start(adapter);
    const caller = new AbortController();

    interpreter.execute({ query: { target: "invoices" } });
    const replacing = runDataSources(dataSources, { adapter, stateStore: store, signal: caller.signal });
    caller.abort();
    asked[0].answer([{ id: "SINV-old" }]);
    asked[1].answer([{ id: "SINV-new" }]);
    await replacing;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(responses).toEqual([]);
    expect(snackbars).toEqual([]);
    expect(store.getValue("$data.invoices.rows")).toBeUndefined();
  });
});