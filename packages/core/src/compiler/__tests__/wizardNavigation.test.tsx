import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ActionInterpreter } from "../../actions/interpreter";
import { evaluate } from "../../expr/evaluate";
import { UIDocumentRenderer } from "../../renderer/UIDocumentRenderer";
import { createDocumentState } from "../../state/createDocumentState";
import type { UIDLDocument, UIDLNode } from "../../types";
import type { Action } from "../../types/actions";
import { validateUidlSemantic } from "../../validate/validateSemantic";
import type { WizardPageMeta } from "../types";
import { compileWizardPage } from "../wizard";

const META: WizardPageMeta = {
  name: "onboarding",
  label: { id: "Orientasi", en: "Onboarding" },
  steps: [
    { id: "company", label: { id: "Perusahaan", en: "Company" }, fields: [{ key: "company_name", label: { id: "Nama perusahaan", en: "Company name" }, widget: "TextField" }] },
    { id: "admin", label: { id: "Admin", en: "Administrator" }, fields: [{ key: "admin_email", label: { id: "Email admin", en: "Administrator email" }, widget: "TextField" }] },
    { id: "review", label: { id: "Tinjauan", en: "Review" }, fields: [{ key: "notes", label: { id: "Catatan", en: "Notes" }, widget: "Textarea" }] },
  ],
};

function compileWizard(): UIDLDocument {
  return compileWizardPage(META, { hostCapabilities: { collections: [META.name], commands: [] }, uiPolicy: { lang: "en" } });
}

function findNode(node: UIDLNode, id: string): UIDLNode | undefined {
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return undefined;
}

function nodeOf(document: UIDLDocument, id: string): UIDLNode {
  const node = findNode(document.root, id);
  if (!node) throw new Error(`The wizard has no node "${id}"`);
  return node;
}

/** The steps whose panel is on screen, by their title. */
function shownSteps(): Array<string | null> {
  return screen.queryAllByRole("heading", { level: 2 }).map((title) => title.textContent);
}

function clickButton(name: string): void {
  fireEvent.click(screen.getByRole("button", { name }));
}

describe("the wizard recipe", () => {
  it("walks from the first step to the last and creates the record", async () => {
    const document = compileWizard();
    const store = createDocumentState(document.state).getState();
    const onCreate = vi.fn().mockResolvedValue({ id: "ONB-001" });
    render(<UIDocumentRenderer document={document} stateStore={store} mutationHandler={onCreate} />);

    expect(shownSteps()).toEqual(["Company"]);
    expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Acme" } });

    clickButton("Next");
    expect(shownSteps()).toEqual(["Administrator"]);

    clickButton("Next");
    expect(shownSteps()).toEqual(["Review"]);
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();

    clickButton("Submit");
    await waitFor(() => expect(store.getValue()).toMatchObject({ formStatus: "success" }));
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenCalledWith({
      operation: "create",
      collection: "onboarding",
      payload: { company_name: "Acme", admin_email: "", notes: "" },
    });
  });

  it("goes back one step at a time", () => {
    render(<UIDocumentRenderer document={compileWizard()} />);
    clickButton("Next");
    clickButton("Next");

    clickButton("Back");
    expect(shownSteps()).toEqual(["Administrator"]);

    clickButton("Back");
    expect(shownSteps()).toEqual(["Company"]);
  });

  it("disables Back on the first step", () => {
    render(<UIDocumentRenderer document={compileWizard()} />);

    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();

    clickButton("Next");
    expect(screen.getByRole("button", { name: "Back" })).toBeEnabled();
  });

  it("stays on the first step where a runtime does not disable Back", () => {
    const document = compileWizard();
    const store = createDocumentState(document.state);
    const [goBack] = nodeOf(document, "wizard-prev-btn").events?.onClick as Action[];

    new ActionInterpreter({ stateStore: store.getState() }).run(goBack);

    expect(store.getState().state.currentStep).toBe(0);
  });

  it("marks the step it shows in the stepper", () => {
    const document = compileWizard();
    const colorsAt = (currentStep: number) =>
      META.steps.map((step) => {
        const color = nodeOf(document, `wizard-step-${step.id}`).props?.color;
        return typeof color === "string" ? color : evaluate((color as { $expr: unknown }).$expr, { state: { currentStep } });
      });

    expect(colorsAt(0)).toEqual(["blue", "gray", "gray"]);
    expect(colorsAt(1)).toEqual(["gray", "blue", "gray"]);
    expect(colorsAt(2)).toEqual(["gray", "gray", "blue"]);
  });

  it("writes only expressions the grammar defines", () => {
    expect(validateUidlSemantic(compileWizard()).issues).toEqual([]);
  });
});
