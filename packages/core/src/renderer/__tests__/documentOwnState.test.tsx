import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { createDocumentState } from "../../state/createDocumentState";
import { createInMemoryAdapter } from "../../data/adapters/inMemory";
import type { UIDLDocument } from "../../types";

/**
 * A document that is mounted without a state store from the host keeps its own state. It
 * starts from `document.state`, actions change it, and the screen follows.
 */
function answerDocument(overrides: Partial<UIDLDocument> = {}): UIDLDocument {
  return {
    version: "1.0.0",
    id: "answer",
    name: "Answer",
    state: { answer: "waiting" },
    root: {
      id: "page",
      type: "Column",
      children: [
        { id: "go", type: "Button", props: { label: "Go" }, events: { onClick: [{ setState: { path: "answer", value: "clicked" } }] } },
        { id: "answer", type: "Text", props: { value: { $bind: "state.answer" } } },
      ],
    },
    ...overrides,
  };
}

function clickGo() {
  fireEvent.click(screen.getByRole("button", { name: "Go" }));
}

describe("a document mounted without a state store from the host", () => {
  it("starts from the document's own state", () => {
    render(<UIDocumentRenderer document={answerDocument()} />);

    expect(screen.getByText("waiting")).toBeInTheDocument();
  });

  it("renders what an action writes", () => {
    render(<UIDocumentRenderer document={answerDocument()} />);
    clickGo();

    expect(screen.getByText("clicked")).toBeInTheDocument();
  });

  it("lets the user type into a field that is bound to state", () => {
    const document = answerDocument({
      state: { query: "" },
      root: {
        id: "search",
        type: "TextField",
        props: { label: "Search", value: { $bind: "state.query" }, placeholder: "Type here" },
        events: { onChange: [{ setState: { path: "query", value: null } }] },
      },
    });

    render(<UIDocumentRenderer document={document} />);
    const input = screen.getByPlaceholderText("Type here") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "invoice-001" } });

    expect(input.value).toBe("invoice-001");
  });

  it("runs a declared query through the host's adapter", async () => {
    const adapter = createInMemoryAdapter({ seed: { SalesInvoice: [{ id: "SINV-001", customer: "Andalan" }] } });
    const document = answerDocument({
      dataSources: { invoices: { $query: { collection: "SalesInvoice" } } },
      root: {
        id: "table",
        type: "DataTable",
        props: { title: "Invoices", dataSource: "invoices", columns: [{ key: "id", label: "Invoice" }] },
      },
    });

    render(<UIDocumentRenderer document={document} dataAdapter={adapter} />);

    expect(await screen.findByText("SINV-001")).toBeInTheDocument();
  });

  it("keeps its state when the host renders the same document again", () => {
    const document = answerDocument();

    const view = render(<UIDocumentRenderer document={document} session={{ user: "ana" }} />);
    clickGo();
    view.rerender(<UIDocumentRenderer document={document} session={{ user: "budi" }} />);

    expect(screen.getByText("clicked")).toBeInTheDocument();
  });

  it("keeps its state when the host passes an equal copy of the document", () => {
    const view = render(<UIDocumentRenderer document={answerDocument()} />);
    clickGo();
    view.rerender(<UIDocumentRenderer document={answerDocument()} />);

    expect(screen.getByText("clicked")).toBeInTheDocument();
  });

  it("starts over when the host passes another document", () => {
    const view = render(<UIDocumentRenderer document={answerDocument()} />);
    clickGo();
    view.rerender(<UIDocumentRenderer document={answerDocument({ id: "another" })} />);

    expect(screen.getByText("waiting")).toBeInTheDocument();
  });

  it("shows the new state when the host passes the same document with other state", () => {
    const view = render(<UIDocumentRenderer document={answerDocument()} />);
    clickGo();
    view.rerender(<UIDocumentRenderer document={answerDocument({ state: { answer: "pushed by the host" } })} />);

    expect(screen.getByText("pushed by the host")).toBeInTheDocument();
  });

  it("leaves the host's document as it was", () => {
    const document = answerDocument({
      state: { form: { customer: "" } },
      root: {
        id: "customer",
        type: "TextField",
        props: { label: "Customer", value: { $bind: "state.form.customer" }, placeholder: "Customer name" },
        events: { onChange: [{ setState: { path: "form.customer", value: null } }] },
      },
    });

    render(<UIDocumentRenderer document={document} />);
    const input = screen.getByPlaceholderText("Customer name") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Andalan" } });

    expect(input.value).toBe("Andalan");
    expect(document.state).toEqual({ form: { customer: "" } });
  });

  it("starts from the document's state again when it is mounted a second time", () => {
    const document = answerDocument();

    const first = render(<UIDocumentRenderer document={document} />);
    clickGo();
    first.unmount();
    render(<UIDocumentRenderer document={document} />);

    expect(screen.getByText("waiting")).toBeInTheDocument();
  });

  it("works on the host's store as soon as the host passes one", () => {
    const store = createDocumentState({ answer: "from the host" }).getState();

    const view = render(<UIDocumentRenderer document={answerDocument()} />);
    view.rerender(<UIDocumentRenderer document={answerDocument()} stateStore={store} />);
    expect(screen.getByText("from the host")).toBeInTheDocument();
    clickGo();

    expect(store.getValue("answer")).toBe("clicked");
    expect(screen.getByText("clicked")).toBeInTheDocument();
  });

  it("starts from the document's state again after the host took its store away", () => {
    const store = createDocumentState({ answer: "from the host" }).getState();
    const document = answerDocument();

    const view = render(<UIDocumentRenderer document={document} />);
    clickGo();
    view.rerender(<UIDocumentRenderer document={document} stateStore={store} />);
    view.rerender(<UIDocumentRenderer document={document} />);

    expect(screen.getByText("waiting")).toBeInTheDocument();
  });
});
