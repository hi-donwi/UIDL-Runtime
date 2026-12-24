import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActionInterpreter } from "../interpreter";
import { createEventBus } from "../eventBus";
import type { Action } from "../../types/actions";

/** The toast of a failure says that it is one. It had the green check of a confirmation. */
describe("ActionInterpreter - what a snackbar reports", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function snackbarOf(actions: Action[], options: Partial<ConstructorParameters<typeof ActionInterpreter>[0]> = {}) {
    const bus = createEventBus();
    const snackbars: unknown[] = [];
    bus.on("snackbar", (payload) => snackbars.push(payload));
    const interpreter = new ActionInterpreter({ eventBus: bus, apiAllowlist: ["api.example.com"], ...options });
    for (const action of actions) interpreter.execute(action);
    await vi.waitFor(() => expect(snackbars).toHaveLength(1));
    return snackbars[0];
  }

  const get: Action = { api: { url: "https://api.example.com/a", method: "GET" } };

  it.each<[string, Action]>([
    ["a mutation", { mutate: { operation: "create", collection: "Invoice" } }],
    ["a command", { command: { name: "archive" } }],
    ["a download", { download: { url: "https://api.example.com/file" } } as Action],
    ["a query", { query: { target: "invoices" } } as Action],
    ["a request", get],
  ])("is an error where %s fails", async (_name, action) => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    expect(await snackbarOf([action])).toMatchObject({ tone: "error", duration: 5000 });
  });

  it("is an error where too many requests are under way", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => undefined)));
    expect(await snackbarOf([get, get], { apiMaxConcurrentCalls: 1 })).toMatchObject({ tone: "error" });
  });

  it("is what the document says where the document shows it", async () => {
    expect(await snackbarOf([{ showSnackbar: { message: "Saved" } }])).toEqual({ message: "Saved", duration: 3000 });
  });
});
