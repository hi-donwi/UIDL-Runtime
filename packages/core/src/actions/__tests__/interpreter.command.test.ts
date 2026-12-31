import { describe, expect, it, vi } from "vitest";
import { ActionInterpreter } from "../interpreter";
import { createEventBus } from "../eventBus";
import { createDocumentState } from "../../state/createDocumentState";
import { DataError } from "../../data/errors";

describe("ActionInterpreter - command field errors", () => {
  it("writes the field errors of a refusal and empties them when the command is sent again", async () => {
    const store = createDocumentState({ save: { fields: { old: "stale" } } });
    const bus = createEventBus();
    const commandHandler = vi
      .fn()
      .mockRejectedValueOnce(new DataError("Email is taken", "conflict", { email: "taken" }))
      .mockResolvedValueOnce({ id: 1 });
    const interpreter = new ActionInterpreter({ stateStore: store.getState(), eventBus: bus, commandHandler });
    const save = { command: { name: "contact.save", statusPath: "save.status", fieldErrorsPath: "save.fields" } };
    const settled = () => new Promise((resolve) => bus.on("command-response", resolve));

    const refused = settled();
    interpreter.execute(save);
    expect(store.getState().state.save).toMatchObject({ status: "loading", fields: {} });
    await refused;
    expect(store.getState().state.save).toMatchObject({ status: "error", fields: { email: "taken" } });

    const accepted = settled();
    interpreter.execute(save);
    expect(store.getState().state.save).toMatchObject({ fields: {} });
    await accepted;
    expect(store.getState().state.save).toMatchObject({ status: "success", fields: {} });
  });
});
