import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import type { DocumentErrorReport } from "../documentErrors";
import { createRegistry } from "../../registry/registry";
import type { UIDLDocument, UIDLNode } from "../../types";

/**
 * A node the runtime cannot render is left out and the rest of the document is shown. Only a
 * development build used to say so, in the console. The host is told through `onError`
 * (ADR-0017).
 */
function documentWith(children: UIDLNode[], more: Partial<UIDLDocument> = {}): UIDLDocument {
  return {
    version: "1.0.0",
    id: "orders",
    name: "Orders",
    root: { id: "page", type: "Column", children: [{ id: "title", type: "Text", props: { value: "Orders" } }, ...children] },
    ...more,
  };
}

const card: UIDLNode = { id: "summary", type: "Card", children: [{ id: "total", type: "Text", props: { value: "Total 12" } }] };

const unknownType: DocumentErrorReport = {
  code: "UNSUPPORTED_COMPONENT",
  message: "Unknown node type: Card",
  source: "render",
  fatal: false,
  nodeId: "summary",
};

describe("a node the runtime cannot render", () => {
  let warn: MockInstance;
  let error: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("of a type the registry does not hold", () => {
    it("is left out with what is below it, the rest is shown, and the host is told", () => {
      const onError = vi.fn();

      render(<UIDocumentRenderer document={documentWith([card])} onError={onError} />);

      expect(screen.getByText("Orders")).toBeInTheDocument();
      expect(screen.queryByText("Total 12")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(unknownType);
    });

    it("is still named in the console of a development build", () => {
      render(<UIDocumentRenderer document={documentWith([card])} onError={vi.fn()} />);

      expect(warn).toHaveBeenCalledWith("[uidl-runtime] Unknown node type: Card");
    });

    it("is told for each node", () => {
      const onError = vi.fn();
      const heading: UIDLNode = { id: "subtitle", type: "Heading", props: { text: "Today" } };

      render(<UIDocumentRenderer document={documentWith([card, heading])} onError={onError} />);

      expect(onError.mock.calls.map(([report]) => [report.nodeId, report.message])).toEqual([
        ["summary", "Unknown node type: Card"],
        ["subtitle", "Unknown node type: Heading"],
      ]);
    });

    it("is told once for a node below a repeated one", () => {
      const onError = vi.fn();
      const row: UIDLNode = { id: "row", type: "Row", repeat: { dataSource: "orders", itemName: "order" }, children: [card] };

      render(<UIDocumentRenderer document={documentWith([row], { dataSources: { orders: [{ id: 1 }, { id: 2 }, { id: 3 }] } })} onError={onError} />);

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(unknownType);
    });

    it("is not told to a host whose registry holds the type", () => {
      const onError = vi.fn();
      const registry = createRegistry();
      registry.register({
        type: "Card",
        component: ({ children }) => <section>{children as never}</section>,
        category: "layout",
        acceptsChildren: true,
      });

      render(<UIDocumentRenderer document={documentWith([card])} registry={registry} onError={onError} />);

      expect(screen.getByText("Total 12")).toBeInTheDocument();
      expect(onError).not.toHaveBeenCalled();
    });
  });

  describe("that names a definition", () => {
    it("is told when the document has no such definition", () => {
      const onError = vi.fn();

      render(<UIDocumentRenderer document={documentWith([{ id: "first", type: "Container", componentId: "order-card" }])} onError={onError} />);

      expect(screen.getByText("Orders")).toBeInTheDocument();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith({
        code: "UNSUPPORTED_COMPONENT",
        message: "Unknown componentId: order-card",
        source: "render",
        fatal: false,
        nodeId: "first",
      });
    });

    it("is told when the definitions refer to each other in a circle", () => {
      const onError = vi.fn();
      const definitions: Record<string, UIDLNode> = {
        outer: { id: "outer-root", type: "Container", children: [{ id: "inner-use", type: "Container", componentId: "inner" }] },
        inner: { id: "inner-root", type: "Container", children: [{ id: "outer-use", type: "Container", componentId: "outer" }] },
      };

      render(<UIDocumentRenderer document={documentWith([{ id: "first", type: "Container", componentId: "outer" }], { definitions })} onError={onError} />);

      expect(screen.getByText("Orders")).toBeInTheDocument();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith({
        code: "DOCUMENT_VALIDATION",
        message: "Circular componentId reference detected: outer -> inner -> outer",
        source: "render",
        fatal: false,
        nodeId: "first__inner-use__outer-use",
      });
    });
  });

  describe("that names a custom component", () => {
    const signature: UIDLNode = { id: "signature", type: "custom", props: { component: "Signature" } };

    it("shows the placeholder and tells the host when no such component is registered", () => {
      const onError = vi.fn();

      const { container } = render(<UIDocumentRenderer document={documentWith([signature])} onError={onError} />);

      expect(container.querySelector('[data-custom-slot="Signature"]')).toBeInTheDocument();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith({
        code: "UNSUPPORTED_COMPONENT",
        message: 'No custom component "Signature" is registered',
        source: "render",
        fatal: false,
        nodeId: "signature",
      });
    });

    it("tells nothing when the host has registered it", () => {
      const onError = vi.fn();

      render(<UIDocumentRenderer document={documentWith([signature])} customComponents={{ Signature: () => <p>Signed</p> }} onError={onError} />);

      expect(screen.getByText("Signed")).toBeInTheDocument();
      expect(onError).not.toHaveBeenCalled();
    });

    it("tells nothing about a slot that names no component", () => {
      const onError = vi.fn();

      const { container } = render(<UIDocumentRenderer document={documentWith([{ id: "aside", type: "slot" }])} onError={onError} />);

      expect(container.querySelector('[data-custom-slot="aside"]')).toBeInTheDocument();
      expect(onError).not.toHaveBeenCalled();
    });
  });

  describe("how often the host is told", () => {
    it("is once, however often the document renders", () => {
      const onError = vi.fn();
      const note: UIDLNode = {
        id: "note",
        type: "TextField",
        props: { label: "Note", value: { $bind: "state.note" } },
        events: { onChange: [{ setState: { path: "note", value: null } }] },
      };
      const echo: UIDLNode = { id: "echo", type: "Text", testId: "echo", props: { value: { $bind: "state.note" } } };

      render(<UIDocumentRenderer document={documentWith([card, note, echo], { state: { note: "" } })} onError={onError} />);
      fireEvent.change(screen.getByLabelText("Note"), { target: { value: "late" } });
      fireEvent.change(screen.getByLabelText("Note"), { target: { value: "late delivery" } });

      expect(screen.getByTestId("echo")).toHaveTextContent("late delivery");
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it("is once more for another document", () => {
      const onError = vi.fn();
      const { rerender } = render(<UIDocumentRenderer document={documentWith([card])} onError={onError} />);

      rerender(<UIDocumentRenderer document={documentWith([card], { id: "orders-archive" })} onError={onError} />);

      expect(onError).toHaveBeenCalledTimes(2);
    });

    it("is from when the host starts to listen", () => {
      const onError = vi.fn();
      const document = documentWith([card]);
      const { rerender } = render(<UIDocumentRenderer document={document} />);

      rerender(<UIDocumentRenderer document={document} onError={onError} />);
      rerender(<UIDocumentRenderer document={document} onError={onError} />);

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith(unknownType);
    });

    it("is once more when the host goes back to a document it has shown before", () => {
      const onError = vi.fn();
      const orders = documentWith([card]);
      const archive = documentWith([card], { id: "orders-archive" });
      const { rerender } = render(<UIDocumentRenderer document={orders} onError={onError} />);

      rerender(<UIDocumentRenderer document={archive} onError={onError} />);
      rerender(<UIDocumentRenderer document={orders} onError={onError} />);

      expect(onError).toHaveBeenCalledTimes(3);
    });

    it("is once when the host builds the document as it renders and keeps the report", () => {
      const onError = vi.fn();
      function Host() {
        const [reports, setReports] = useState<DocumentErrorReport[]>([]);
        return (
          <>
            <p>Reports: {reports.length}</p>
            <UIDocumentRenderer
              document={documentWith([card])}
              onError={(report) => {
                onError(report);
                setReports((earlier) => [...earlier, report]);
              }}
            />
          </>
        );
      }

      render(<Host />);

      expect(screen.getByText("Reports: 1")).toBeInTheDocument();
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it("is after the commit, so a host may keep the report in its state", () => {
      function Host() {
        const [report, setReport] = useState<DocumentErrorReport | null>(null);
        return (
          <>
            <p>{report ? `Reported ${report.code}` : "Nothing reported"}</p>
            <UIDocumentRenderer document={documentWith([card])} onError={setReport} />
          </>
        );
      }

      render(<Host />);

      expect(screen.getByText("Reported UNSUPPORTED_COMPONENT")).toBeInTheDocument();
      const complaints = error.mock.calls.filter(([first]) => typeof first === "string" && first.includes("Cannot update a component"));
      expect(complaints).toEqual([]);
    });
  });

  describe("in a document that also throws", () => {
    it("is told before the failure that takes the document off the screen", () => {
      const onError = vi.fn();
      const broken: UIDLNode = { id: "save", type: "Button", props: { label: { $bind: "state.customer" } } };

      render(<UIDocumentRenderer document={documentWith([card, broken], { state: { customer: { name: "Ana" } } })} onError={onError} />);

      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(onError.mock.calls.map(([report]) => [report.code, report.nodeId, report.fatal])).toEqual([
        ["UNSUPPORTED_COMPONENT", "summary", false],
        ["RUNTIME", undefined, true],
      ]);
    });

    it("is told again after a retry", () => {
      const onError = vi.fn();
      const broken: UIDLNode = { id: "save", type: "Button", props: { label: { $bind: "state.customer" } } };

      render(
        <UIDocumentRenderer
          document={documentWith([card, broken], { state: { customer: { name: "Ana" } } })}
          onError={onError}
          errorFallback={(_report, retry) => <button onClick={retry}>Try again</button>}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));

      expect(onError.mock.calls.map(([report]) => report.code)).toEqual([
        "UNSUPPORTED_COMPONENT",
        "RUNTIME",
        "UNSUPPORTED_COMPONENT",
        "RUNTIME",
      ]);
    });
  });
});
