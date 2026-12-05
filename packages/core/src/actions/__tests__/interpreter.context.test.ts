import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionInterpreter, type ActionContext } from "../interpreter";
import { createEventBus } from "../eventBus";
import { createDocumentState } from "../../state/createDocumentState";
import type { Action } from "../../types/actions";

/**
 * One interpreter serves a mounted document for as long as it is mounted. The host's side of
 * its context is replaced after every render; the event bus, the state store and the count of
 * `api` calls in flight are not.
 */
const createInvoice: Action = { mutate: { operation: "create", collection: "Invoice" } };
const callApi: Action = { api: { url: "https://api.example.com/data", method: "GET" } };

function collect(bus: ReturnType<typeof createEventBus>, topic: string): Array<Record<string, unknown>> {
  const payloads: Array<Record<string, unknown>> = [];
  bus.on(topic, (payload) => payloads.push(payload as Record<string, unknown>));
  return payloads;
}

describe("ActionInterpreter.updateContext", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("calls the handler it was given last", () => {
    const first = vi.fn().mockResolvedValue({});
    const second = vi.fn().mockResolvedValue({});
    const interpreter = new ActionInterpreter({ mutationHandler: first });

    interpreter.updateContext({ mutationHandler: second });
    interpreter.execute(createInvoice);

    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it("evaluates expressions against the session and the data it was given last", () => {
    const store = createDocumentState({}).getState();
    const interpreter = new ActionInterpreter({ stateStore: store, session: { user: "ana" }, data: { items: [1] } });

    interpreter.updateContext({ session: { user: "budi" }, data: { items: [1, 2] } });
    interpreter.execute({ setState: { path: "user", value: { $expr: { path: "session.user" } } } });
    interpreter.execute({ setState: { path: "items", value: { $expr: { path: "data.items" } } } });

    expect(store.getValue("user")).toBe("budi");
    expect(store.getValue("items")).toEqual([1, 2]);
  });

  it("reports an action that was already running to the event bus it was created with", async () => {
    let settle: (value: { id: string }) => void = () => undefined;
    const pending = new Promise<{ id: string }>((resolve) => {
      settle = resolve;
    });
    const bus = createEventBus();
    const responses = collect(bus, "mutation-response");
    const interpreter = new ActionInterpreter({ eventBus: bus, mutationHandler: () => pending });

    interpreter.execute(createInvoice);
    interpreter.updateContext({});
    settle({ id: "SINV-001" });
    await vi.waitFor(() => expect(responses).toHaveLength(1));

    expect(responses[0]).toMatchObject({ success: true, data: { id: "SINV-001" } });
  });

  it("keeps the state store it was created with", () => {
    const first = createDocumentState({}).getState();
    const second = createDocumentState({}).getState();
    const interpreter = new ActionInterpreter({ stateStore: first });
    const whole: ActionContext = { stateStore: second, eventBus: createEventBus() };

    interpreter.updateContext(whole);
    interpreter.execute({ setState: { path: "answer", value: 42 } });

    expect(first.getValue("answer")).toBe(42);
    expect(second.getValue("answer")).toBeUndefined();
  });

  it("puts a field that is left out back to its default", () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal("fetch", fetchMock);
    const bus = createEventBus();
    const responses = collect(bus, "api-response");
    const interpreter = new ActionInterpreter({ eventBus: bus, apiAllowlist: ["api.example.com"] });

    interpreter.updateContext({});
    interpreter.execute(callApi);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(responses).toEqual([{ success: false, error: expect.stringContaining("disabled by default") }]);
  });

  it("keeps counting the api calls in flight", () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal("fetch", fetchMock);
    const bus = createEventBus();
    const responses = collect(bus, "api-response");
    const host = { apiAllowlist: ["api.example.com"], apiMaxConcurrentCalls: 1 };
    const interpreter = new ActionInterpreter({ ...host, eventBus: bus });

    interpreter.execute(callApi);
    interpreter.updateContext(host);
    interpreter.execute(callApi);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(responses).toEqual([{ success: false, error: expect.stringContaining("Too many concurrent") }]);
  });
});
