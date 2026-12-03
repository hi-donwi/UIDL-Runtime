import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import type { UIDLDocument } from "../../types";

/** A condition as a broken generator or a hand edit leaves it: the operands are not a list. */
const UNREADABLE = { "==": 5 };

function documentWith(overrides: Partial<UIDLDocument>): UIDLDocument {
  return { version: "1.0.0", id: "invoices", name: "Invoices", root: { id: "page", type: "Column" }, ...overrides };
}

describe("a document with an expression the evaluator cannot read", () => {
  it("renders the screen without the node whose condition it cannot read", () => {
    const document = documentWith({
      root: {
        id: "page",
        type: "Column",
        children: [
          { id: "title", type: "Text", props: { value: "Invoice list" } },
          { id: "approvers", type: "Text", props: { value: "Only for approvers" }, visibility: { condition: UNREADABLE } },
        ],
      },
    });

    render(<UIDocumentRenderer document={document} />);

    expect(screen.getByText("Invoice list")).toBeInTheDocument();
    expect(screen.queryByText("Only for approvers")).not.toBeInTheDocument();
  });

  it("renders a prop whose expression it cannot read as a missing value", () => {
    const document = documentWith({
      root: {
        id: "page",
        type: "Column",
        children: [
          { id: "title", type: "Text", props: { value: "Invoice list" } },
          { id: "total", type: "Text", testId: "total", props: { value: { $expr: { "??": [{ and: null }, "No total yet"] } } } },
        ],
      },
    });

    render(<UIDocumentRenderer document={document} />);

    expect(screen.getByText("Invoice list")).toBeInTheDocument();
    expect(screen.getByTestId("total")).toHaveTextContent("No total yet");
  });

  it("takes the else branch of an action whose condition it cannot read", () => {
    const document = documentWith({
      state: { answer: "waiting" },
      root: {
        id: "page",
        type: "Column",
        children: [
          {
            id: "go",
            type: "Button",
            props: { label: "Go" },
            events: {
              onClick: [
                {
                  if: {
                    condition: UNREADABLE,
                    then: { setState: { path: "answer", value: "met" } },
                    else: { setState: { path: "answer", value: "not met" } },
                  },
                },
              ],
            },
          },
          { id: "answer", type: "Text", props: { value: { $bind: "state.answer" } } },
        ],
      },
    });

    render(<UIDocumentRenderer document={document} />);
    fireEvent.click(screen.getByRole("button", { name: "Go" }));

    expect(screen.getByText("not met")).toBeInTheDocument();
  });
});
