import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { ActionInterpreter, type ActionReport } from "../interpreter";
import { createEventBus } from "../eventBus";
import { createDocumentState } from "../../state/createDocumentState";
import type { Action } from "../../types/actions";

/**
 * `execute` is what an event of a widget calls, and nothing reads what it returns. An action
 * that fails there is reported on the event bus as `action-error` (ADR-0017).
 */
function interpreterWith(state: Record<string, unknown> = {}) {
  const store = createDocumentState(state);
  const bus = createEventBus();
  const reports: ActionReport[] = [];
  bus.on("action-error", (payload) => reports.push(payload as ActionReport));
  const interpreter = new ActionInterpreter({ stateStore: store.getState(), eventBus: bus });
  return { interpreter, store, reports };
}

const unknownAction = { launchRocket: { at: "dawn" } } as unknown as Action;

describe("ActionInterpreter - an action that fails in execute", () => {
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is reported on the event bus with the code of the failure", () => {
    const { interpreter, reports } = interpreterWith();

    interpreter.execute(unknownAction);

    expect(reports).toEqual([
      {
        ok: false,
        action: unknownAction,
        error: { code: "UNKNOWN_ACTION", message: expect.stringContaining('no handler for key "launchRocket"') },
      },
    ]);
  });

  it("is reported for a state path a document may not write", () => {
    const { interpreter, reports } = interpreterWith();

    interpreter.execute({ setState: { path: "$data.orders.rows", value: [] } });

    expect(reports).toHaveLength(1);
    expect(reports[0].error?.code).toBe("INVALID_STATE");
  });

  it("is reported once for the action the event ran, and what ran before it stays", () => {
    const { interpreter, store, reports } = interpreterWith({ step: 0 });
    const sequence: Action = {
      sequence: [{ setState: { path: "step", value: 1 } }, unknownAction, { setState: { path: "step", value: 2 } }],
    };

    interpreter.execute(sequence);

    expect(reports).toHaveLength(1);
    expect(reports[0].action).toBe(sequence);
    expect(store.getState().state.step).toBe(1);
  });

  it("is still named in the console of a development build", () => {
    const { interpreter } = interpreterWith();

    interpreter.execute(unknownAction);

    expect(warn).toHaveBeenCalledWith(
      "[uidl-runtime] Action execution failed:",
      expect.objectContaining({ code: "UNKNOWN_ACTION" }),
      unknownAction,
    );
  });

  it("is not reported for an action that runs", () => {
    const { interpreter, store, reports } = interpreterWith({ step: 0 });

    interpreter.execute({ setState: { path: "step", value: 1 } });

    expect(store.getState().state.step).toBe(1);
    expect(reports).toEqual([]);
  });

  it("is not reported by run, which hands the report to its caller", () => {
    const { interpreter, reports } = interpreterWith();

    const report = interpreter.run(unknownAction);

    expect(report.ok).toBe(false);
    expect(report.error?.code).toBe("UNKNOWN_ACTION");
    expect(reports).toEqual([]);
  });
});
