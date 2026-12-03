import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionInterpreter, type ActionHostContext, type ActionReport } from "../interpreter";
import { createEventBus } from "../eventBus";
import { createDocumentState } from "../../state/createDocumentState";
import { createInMemoryAdapter } from "../../data";
import type { Action } from "../../types/actions";

/**
 * `onSuccess` and `onError` are actions of their own. One that fails is reported like any
 * other action, and the outcome of the action before it stays what it was: a write the host
 * has accepted is not turned into a failure by the action that follows it.
 */
type Outcome = "resolves" | "rejects";

interface FollowUps {
  onSuccess?: Action;
  onError?: Action;
}

interface Kind {
  name: string;
  /** The topic of the response on the event bus. */
  topic: string;
  /** Where the status of the action is written. */
  statusPath: string;
  host: (outcome: Outcome) => ActionHostContext;
  action: (followUps: FollowUps) => Action;
}

function handler(outcome: Outcome) {
  return outcome === "resolves"
    ? vi.fn().mockResolvedValue({ id: "ORD-1" })
    : vi.fn().mockRejectedValue(new Error("The server said no"));
}

function adapter(outcome: Outcome) {
  const inMemory = createInMemoryAdapter({ seed: { Order: [{ id: "ORD-1" }] } });
  if (outcome === "rejects") vi.spyOn(inMemory, "query").mockRejectedValue(new Error("The server said no"));
  return inMemory;
}

const kinds: Kind[] = [
  {
    name: "mutate",
    topic: "mutation-response",
    statusPath: "write.status",
    host: (outcome) => ({ mutationHandler: handler(outcome) }),
    action: (followUps) => ({ mutate: { operation: "create", collection: "Order", statusPath: "write.status", ...followUps } }),
  },
  {
    name: "command",
    topic: "command-response",
    statusPath: "write.status",
    host: (outcome) => ({ commandHandler: handler(outcome) }),
    action: (followUps) => ({ command: { name: "orders.archive", statusPath: "write.status", ...followUps } }),
  },
  {
    name: "download",
    topic: "download-response",
    statusPath: "write.status",
    host: (outcome) => ({ downloadHandler: handler(outcome) }),
    action: (followUps) => ({ download: { url: "/files/orders.csv", statusPath: "write.status", ...followUps } }),
  },
  {
    name: "query",
    topic: "query-response",
    statusPath: "$data.orders.status",
    host: (outcome) => ({ dataSources: { orders: { $query: { collection: "Order" } } }, dataAdapter: adapter(outcome) }),
    action: (followUps) => ({ query: { target: "orders", ...followUps } }),
  },
];

const unknownAction = { launchRocket: { at: "dawn" } } as unknown as Action;
const noteOnSuccess: Action = { setState: { path: "followUp", value: "onSuccess ran" } };
const noteOnError: Action = { setState: { path: "followUp", value: "onError ran" } };

function start(kind: Kind, outcome: Outcome, followUps: FollowUps) {
  const store = createDocumentState({});
  const bus = createEventBus();
  const responses: Array<{ success: boolean }> = [];
  const snackbars: unknown[] = [];
  const failures: ActionReport[] = [];
  bus.on(kind.topic, (payload) => responses.push(payload as { success: boolean }));
  bus.on("snackbar", (payload) => snackbars.push(payload));
  bus.on("action-error", (payload) => failures.push(payload as ActionReport));

  const interpreter = new ActionInterpreter({ ...kind.host(outcome), stateStore: store.getState(), eventBus: bus });
  interpreter.execute(kind.action(followUps));

  return { store: store.getState(), responses, snackbars, failures };
}

/** Lets the action settle and its follow-up run, and gives Node the time to name a promise nobody handled. */
async function settled(responses: unknown[]): Promise<void> {
  await vi.waitFor(() => expect(responses.length).toBeGreaterThan(0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe.each(kinds)("ActionInterpreter - the follow-up of a $name action", (kind) => {
  const unhandled: unknown[] = [];
  const noteUnhandled = (reason: unknown) => unhandled.push(reason);

  beforeEach(() => {
    unhandled.length = 0;
    process.on("unhandledRejection", noteUnhandled);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.off("unhandledRejection", noteUnhandled);
    vi.restoreAllMocks();
  });

  it("runs onSuccess after a success and onError after a failure", async () => {
    const succeeded = start(kind, "resolves", { onSuccess: noteOnSuccess, onError: noteOnError });
    const failed = start(kind, "rejects", { onSuccess: noteOnSuccess, onError: noteOnError });
    await settled(succeeded.responses);
    await settled(failed.responses);

    expect(succeeded.store.getValue("followUp")).toBe("onSuccess ran");
    expect(succeeded.failures).toEqual([]);
    expect(failed.store.getValue("followUp")).toBe("onError ran");
    expect(failed.failures).toEqual([]);
  });

  it("stays a success when onSuccess fails, and the failure of onSuccess is reported", async () => {
    const { store, responses, snackbars, failures } = start(kind, "resolves", { onSuccess: unknownAction, onError: noteOnError });
    await settled(responses);

    expect(responses).toEqual([expect.objectContaining({ success: true })]);
    expect(store.getValue(kind.statusPath)).toBe("success");
    expect(snackbars).toEqual([]);
    expect(store.getValue("followUp")).toBeUndefined();
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ ok: false, action: unknownAction, error: { code: "UNKNOWN_ACTION" } });
  });

  it("stays one failure when onError fails, and the failure of onError is reported", async () => {
    const { store, responses, snackbars, failures } = start(kind, "rejects", { onSuccess: noteOnSuccess, onError: unknownAction });
    await settled(responses);

    expect(responses).toEqual([expect.objectContaining({ success: false })]);
    expect(store.getValue(kind.statusPath)).toBe("error");
    expect(snackbars).toHaveLength(1);
    expect(store.getValue("followUp")).toBeUndefined();
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ ok: false, action: unknownAction, error: { code: "UNKNOWN_ACTION" } });
  });

  it("leaves no promise unhandled when onError fails", async () => {
    const { responses } = start(kind, "rejects", { onError: unknownAction });
    await settled(responses);

    expect(unhandled).toEqual([]);
  });
});
