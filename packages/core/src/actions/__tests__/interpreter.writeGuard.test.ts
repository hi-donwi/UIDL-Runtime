import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionInterpreter } from "../interpreter";
import { createDocumentState } from "../../state/createDocumentState";
import { ERROR_CODES } from "../../errors/errors";
import type { Action } from "../../types/actions";

/** Every field through which a document action names a state path to write. */
const WRITERS: Array<[field: string, build: (path: string) => Action]> = [
  ["setState.path", (path) => ({ setState: { path, value: "written" } })],
  ["mutate.statusPath", (path) => ({ mutate: { operation: "create", collection: "Invoice", statusPath: path } })],
  ["mutate.errorPath", (path) => ({ mutate: { operation: "create", collection: "Invoice", errorPath: path } })],
  ["mutate.fieldErrorsPath", (path) => ({ mutate: { operation: "create", collection: "Invoice", fieldErrorsPath: path } })],
  ["mutate.resultPath", (path) => ({ mutate: { operation: "create", collection: "Invoice", resultPath: path } })],
  ["command.statusPath", (path) => ({ command: { name: "invoice.post", statusPath: path } })],
  ["command.errorPath", (path) => ({ command: { name: "invoice.post", errorPath: path } })],
  ["command.fieldErrorsPath", (path) => ({ command: { name: "invoice.post", fieldErrorsPath: path } })],
  ["command.resultPath", (path) => ({ command: { name: "invoice.post", resultPath: path } })],
  ["download.statusPath", (path) => ({ download: { url: "/files/invoice.pdf", statusPath: path } })],
  ["download.errorPath", (path) => ({ download: { url: "/files/invoice.pdf", errorPath: path } })],
  ["download.resultPath", (path) => ({ download: { url: "/files/invoice.pdf", resultPath: path } })],
  ["api.dataSource", (path) => ({ api: { url: "https://api.example.test/invoices", method: "GET", dataSource: path } })],
];

const REFUSED_PATHS = [
  "$data.invoices.rows",
  "state.$data.invoices.rows",
  "__proto__.polluted",
  "settings.constructor.polluted",
];

function initialState() {
  return { $data: { invoices: { status: "success", rows: [{ id: "SINV-001" }], total: 1, error: null } } };
}

function setup() {
  const store = createDocumentState(initialState());
  const mutationHandler = vi.fn().mockResolvedValue({ record: { id: "SINV-002" } });
  const commandHandler = vi.fn().mockResolvedValue({ posted: true });
  const downloadHandler = vi.fn().mockResolvedValue({ saved: true });
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify([{ id: "remote" }]), { status: 200, headers: { "content-type": "application/json" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const interpreter = new ActionInterpreter({
    stateStore: store.getState(),
    mutationHandler,
    commandHandler,
    downloadHandler,
    apiAllowlist: ["api.example.test"],
  });
  return { store, interpreter, hostCalls: [mutationHandler, commandHandler, downloadHandler, fetchMock] };
}

/** Lets a handler, a fetch and the writes that follow them run, had the action started any. */
function settle() {
  return new Promise((resolve) => setTimeout(resolve, 20));
}

describe("ActionInterpreter - state paths a document may not write", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete (Object.prototype as Record<string, unknown>).polluted;
  });

  describe.each(WRITERS)("%s", (field, build) => {
    it.each(REFUSED_PATHS)("refuses %s before the host is called or the state changes", async (path) => {
      const { store, interpreter, hostCalls } = setup();

      const report = interpreter.run(build(path));
      await settle();

      expect(report.ok).toBe(false);
      expect(report.error?.code).toBe(ERROR_CODES.INVALID_STATE);
      expect(report.error?.message).toContain(field);
      expect(report.error?.message).toContain(`"${path}"`);
      for (const hostCall of hostCalls) expect(hostCall).not.toHaveBeenCalled();
      expect(store.getState().state).toEqual(initialState());
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });
  });

  it.each([
    ["save.status", "a path below the state"],
    ["state.save.status", "a path that starts with its scope"],
  ])("writes %s, %s, to the same place", async (path) => {
    const { store, interpreter } = setup();

    for (const [, build] of WRITERS) {
      store.getState().setState("save", { status: "untouched" });
      expect(interpreter.run(build(path)).ok).toBe(true);
      await settle();
      expect(store.getState().state).not.toHaveProperty("state");
      expect(store.getState().state.save).not.toEqual({ status: "untouched" });
    }
  });

  it("reports a path that is not a string as INVALID_STATE", () => {
    const { store, interpreter, hostCalls } = setup();

    const reports = [
      interpreter.run({ setState: { path: 5, value: "written" } } as unknown as Action),
      interpreter.run({ setState: { path: "", value: "written" } }),
      interpreter.run({ setState: { path: "state.", value: "written" } }),
      interpreter.run({ mutate: { operation: "create", collection: "Invoice", resultPath: { nested: true } } } as unknown as Action),
    ];

    for (const report of reports) {
      expect(report.ok).toBe(false);
      expect(report.error?.code).toBe(ERROR_CODES.INVALID_STATE);
    }
    for (const hostCall of hostCalls) expect(hostCall).not.toHaveBeenCalled();
    expect(store.getState().state).toEqual(initialState());
  });

  it("still writes every path field of an action that names ordinary state", async () => {
    const { store, interpreter, hostCalls } = setup();

    const report = interpreter.run({
      mutate: {
        operation: "create",
        collection: "Invoice",
        statusPath: "save.status",
        errorPath: "save.error",
        fieldErrorsPath: "save.fieldErrors",
        resultPath: "save.result",
      },
    });
    await settle();

    expect(report.ok).toBe(true);
    expect(hostCalls[0]).toHaveBeenCalledTimes(1);
    expect(store.getState().state.save).toEqual({
      status: "success",
      error: undefined,
      fieldErrors: {},
      result: { record: { id: "SINV-002" } },
    });
  });
});
