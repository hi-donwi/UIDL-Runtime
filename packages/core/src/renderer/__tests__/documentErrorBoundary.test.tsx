import { Component, useEffect, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { renderUIDocument } from "../renderDocument";
import type { DocumentErrorReport } from "../documentErrors";
import { createRegistry } from "../../registry/registry";
import { validateAndSanitizeUidl } from "../../services/aiPipeline";
import { DocumentVersionError } from "../../version";
import type { ComponentRegistry, UIDLDocument, UIDLNode } from "../../types";

/**
 * A document that fails while it renders must not take the page of its host down, and the
 * host must be told what failed (ADR-0017).
 */
const FALLBACK_TEXT = "This content could not be displayed.";

function documentWith(root: UIDLNode, more: Partial<UIDLDocument> = {}): UIDLDocument {
  return { version: "1.0.0", id: "failing", name: "Failing", root, ...more };
}

/** A document with a heading of its own and `node` below it. */
function pageWith(node: UIDLNode, more: Partial<UIDLDocument> = {}): UIDLDocument {
  return documentWith(
    { id: "page", type: "Column", children: [{ id: "title", type: "Text", props: { value: "Invoices", heading: 2 } }, node] },
    more,
  );
}

/** A page of the host with the document somewhere on it. */
function HostPage({ children }: { children: ReactNode }) {
  return (
    <main>
      <h1>Host page</h1>
      {children}
    </main>
  );
}

/** A registry with `HostChart`, a widget of the host that throws `thrown` for as long as `fails` says so. */
function registryWithBrokenWidget(thrown: unknown, fails: () => boolean = () => true): ComponentRegistry {
  function HostChart() {
    if (fails()) throw thrown;
    return <p>Chart of the host</p>;
  }
  const registry = createRegistry();
  registry.register({ type: "HostChart", component: HostChart, category: "data", acceptsChildren: false });
  return registry;
}

const hostChart: UIDLNode = { id: "chart", type: "HostChart" };

/** Documents that pass validation and make one of the runtime's own widgets throw. */
const documentsThatThrow: Array<[string, UIDLDocument]> = [
  [
    "a Button whose label is bound to an object",
    pageWith({ id: "save", type: "Button", props: { label: { $bind: "state.customer" } } }, { state: { customer: { name: "Ana" } } }),
  ],
  [
    "a Text with a currency code that does not exist",
    pageWith({ id: "total", type: "Text", props: { value: 1500000, format: "currency", currency: "RUPIAH" } }),
  ],
  [
    "a DataTable whose rows are a string",
    pageWith({ id: "invoices", type: "DataTable", props: { columns: [{ key: "number", label: "Number" }], rows: "$data.invoices" } }),
  ],
  ["a Select whose options are a string", pageWith({ id: "status", type: "Select", props: { options: "open,closed" } })],
];

describe("a document that fails while it renders", () => {
  beforeEach(() => {
    // React logs every error a boundary catches, and the renderer warns in development.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("the page of its host", () => {
    it.each(documentsThatThrow)("is given %s by a host that validates, strict component types included", (_name, document) => {
      const result = validateAndSanitizeUidl(document, { semanticOptions: { strictComponents: true } });

      expect(result.issues).toEqual([]);
      expect(result.success).toBe(true);
    });

    it.each(documentsThatThrow)("stays on screen around %s", (_name, document) => {
      render(
        <HostPage>
          <UIDocumentRenderer document={document} />
        </HostPage>,
      );

      expect(screen.getByRole("heading", { name: "Host page" })).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent(FALLBACK_TEXT);
    });

    it("stays on screen when a widget of the host throws", () => {
      render(
        <HostPage>
          <UIDocumentRenderer document={pageWith(hostChart)} registry={registryWithBrokenWidget(new Error("The widget of the host failed"))} />
        </HostPage>,
      );

      expect(screen.getByRole("heading", { name: "Host page" })).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent(FALLBACK_TEXT);
    });

    it("stays on screen when a custom component of the host throws", () => {
      function Signature(): ReactNode {
        throw new Error("The custom component failed");
      }

      render(
        <HostPage>
          <UIDocumentRenderer
            document={pageWith({ id: "signature", type: "custom", props: { component: "Signature" } })}
            customComponents={{ Signature }}
          />
        </HostPage>,
      );

      expect(screen.getByRole("heading", { name: "Host page" })).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent(FALLBACK_TEXT);
    });

    it("stays on screen when a widget throws in an effect", () => {
      function Tracker() {
        useEffect(() => {
          throw new Error("The effect failed");
        }, []);
        return <p>Tracked</p>;
      }

      render(
        <HostPage>
          <UIDocumentRenderer
            document={pageWith({ id: "tracker", type: "custom", props: { component: "Tracker" } })}
            customComponents={{ Tracker }}
          />
        </HostPage>,
      );

      expect(screen.getByRole("heading", { name: "Host page" })).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent(FALLBACK_TEXT);
    });

    it("stays on screen when the version of the document is not supported", () => {
      render(
        <HostPage>
          <UIDocumentRenderer document={pageWith({ id: "note", type: "Text", props: { value: "Note" } }, { version: "2.0" })} />
        </HostPage>,
      );

      expect(screen.getByRole("heading", { name: "Host page" })).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent(FALLBACK_TEXT);
    });
  });

  describe("what is shown in its place", () => {
    const failing = pageWith(hostChart);
    const registry = registryWithBrokenWidget(new Error("The widget of the host failed"));

    it("is the message of the runtime, and none of the document", () => {
      render(<UIDocumentRenderer document={failing} registry={registry} />);

      expect(screen.getByRole("alert")).toHaveTextContent(FALLBACK_TEXT);
      expect(screen.queryByRole("heading", { name: "Invoices" })).toBeNull();
    });

    it("is in the language of the host", () => {
      render(<UIDocumentRenderer document={failing} registry={registry} locale="id" />);

      expect(screen.getByRole("alert")).toHaveTextContent("Konten ini tidak dapat ditampilkan.");
    });

    it("is the message the host puts in its place", () => {
      render(<UIDocumentRenderer document={failing} registry={registry} messages={{ documentError: "The invoice list is not available." }} />);

      expect(screen.getByRole("alert")).toHaveTextContent("The invoice list is not available.");
    });

    it("is the errorFallback of the host", () => {
      render(<UIDocumentRenderer document={failing} registry={registry} errorFallback={<p>Ask the help desk.</p>} />);

      expect(screen.getByText("Ask the help desk.")).toBeInTheDocument();
      expect(screen.queryByText(FALLBACK_TEXT)).toBeNull();
    });

    it("is what the errorFallback function of the host makes of the report", () => {
      render(
        <UIDocumentRenderer
          document={failing}
          registry={registry}
          errorFallback={(report: DocumentErrorReport) => (
            <p>
              {report.source} failed with {report.code}: {report.message}
            </p>
          )}
        />,
      );

      expect(screen.getByText("render failed with RUNTIME: The widget of the host failed")).toBeInTheDocument();
    });

    it("is nothing when the errorFallback of the host is null", () => {
      const { container } = render(<UIDocumentRenderer document={failing} registry={registry} errorFallback={null} />);

      expect(container).toBeEmptyDOMElement();
    });
  });

  describe("what the host is told", () => {
    it("is the failure, once, with the error that was thrown", () => {
      const thrown = new Error("The widget of the host failed");
      const onError = vi.fn();

      render(<UIDocumentRenderer document={pageWith(hostChart)} registry={registryWithBrokenWidget(thrown)} onError={onError} />);

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith({
        code: "RUNTIME",
        message: "The widget of the host failed",
        source: "render",
        fatal: true,
        cause: thrown,
      });
    });

    it.each([
      ["2.0", "UNSUPPORTED_VERSION"],
      ["one", "MALFORMED_VERSION"],
    ])("carries the code of the taxonomy for the version %s", (version, code) => {
      const onError = vi.fn();

      render(<UIDocumentRenderer document={pageWith({ id: "note", type: "Text", props: { value: "Note" } }, { version })} onError={onError} />);

      expect(onError).toHaveBeenCalledTimes(1);
      const [report] = onError.mock.calls[0] as [DocumentErrorReport];
      expect(report.code).toBe(code);
      expect(report.source).toBe("render");
      expect(report.cause).toBeInstanceOf(DocumentVersionError);
    });

    it("carries RUNTIME when the error has a code that is not one of the taxonomy", () => {
      const thrown = Object.assign(new Error("Connection reset"), { code: "ECONNRESET" });
      const onError = vi.fn();

      render(<UIDocumentRenderer document={pageWith(hostChart)} registry={registryWithBrokenWidget(thrown)} onError={onError} />);

      expect(onError).toHaveBeenCalledWith({ code: "RUNTIME", message: "Connection reset", source: "render", fatal: true, cause: thrown });
    });

    it("carries a thrown text as the message", () => {
      const onError = vi.fn();

      render(<UIDocumentRenderer document={pageWith(hostChart)} registry={registryWithBrokenWidget("no chart today")} onError={onError} />);

      expect(onError).toHaveBeenCalledWith({ code: "RUNTIME", message: "no chart today", source: "render", fatal: true, cause: "no chart today" });
    });

    it("carries any other thrown value as the cause", () => {
      const thrown = { reason: "no chart today" };
      const onError = vi.fn();

      render(<UIDocumentRenderer document={pageWith(hostChart)} registry={registryWithBrokenWidget(thrown)} onError={onError} />);

      expect(onError).toHaveBeenCalledWith({
        code: "RUNTIME",
        message: "A value that is not an error was thrown",
        source: "render",
        fatal: true,
        cause: thrown,
      });
    });

    it("is nothing for a document that renders, which gets no element around it", () => {
      const onError = vi.fn();

      const { container } = render(<UIDocumentRenderer document={documentWith({ id: "note", type: "Text", props: { value: "Note" } })} onError={onError} />);

      expect(container.firstElementChild).toBe(screen.getByText("Note"));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(onError).not.toHaveBeenCalled();
    });

    it("keeps the page of the host when onError itself throws", () => {
      const onError = vi.fn(() => {
        throw new Error("The logger of the host failed");
      });

      render(
        <HostPage>
          <UIDocumentRenderer document={pageWith(hostChart)} registry={registryWithBrokenWidget(new Error("The widget of the host failed"))} onError={onError} />
        </HostPage>,
      );

      expect(onError).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("heading", { name: "Host page" })).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent(FALLBACK_TEXT);
    });
  });

  describe("another try", () => {
    const tryAgain = (_report: DocumentErrorReport, retry: () => void) => <button onClick={retry}>Try again</button>;

    it("renders the document when the fallback of the host calls retry and the widget no longer throws", () => {
      let fails = true;
      render(
        <UIDocumentRenderer
          document={pageWith(hostChart)}
          registry={registryWithBrokenWidget(new Error("Not yet"), () => fails)}
          errorFallback={tryAgain}
        />,
      );

      fails = false;
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));

      expect(screen.getByText("Chart of the host")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Invoices" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    });

    it("tells the host again when the document fails again after a retry", () => {
      const onError = vi.fn();
      render(
        <UIDocumentRenderer
          document={pageWith(hostChart)}
          registry={registryWithBrokenWidget(new Error("Not yet"))}
          onError={onError}
          errorFallback={tryAgain}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: "Try again" }));

      expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
      expect(onError).toHaveBeenCalledTimes(2);
    });

    it("renders another document the host passes", () => {
      const registry = registryWithBrokenWidget(new Error("The widget of the host failed"));
      const { rerender } = render(<UIDocumentRenderer document={pageWith(hostChart)} registry={registry} />);
      expect(screen.getByRole("alert")).toBeInTheDocument();

      rerender(
        <UIDocumentRenderer
          document={documentWith({ id: "note", type: "Text", props: { value: "A document that renders" } }, { id: "sound" })}
          registry={registry}
        />,
      );

      expect(screen.getByText("A document that renders")).toBeInTheDocument();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("keeps the fallback, and tells the host nothing more, while the host passes the same document", () => {
      const failing = pageWith(hostChart);
      const registry = registryWithBrokenWidget(new Error("The widget of the host failed"));
      const onError = vi.fn();
      const { rerender } = render(<UIDocumentRenderer document={failing} registry={registry} onError={onError} />);

      rerender(<UIDocumentRenderer document={failing} registry={registry} onError={onError} theme={undefined} />);

      expect(screen.getByRole("alert")).toHaveTextContent(FALLBACK_TEXT);
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it("does not go round in circles when the host builds the document as it renders and keeps the report", () => {
      const onError = vi.fn();
      function Host() {
        const [report, setReport] = useState<DocumentErrorReport | null>(null);
        const document = pageWith(
          { id: "save", type: "Button", props: { label: { $bind: "state.customer" } } },
          { state: { customer: { name: "Ana" } } },
        );
        return (
          <HostPage>
            <p>{report ? `Reported ${report.code}` : "Nothing reported"}</p>
            <UIDocumentRenderer
              document={document}
              onError={(next) => {
                onError(next);
                setReport(next);
              }}
            />
          </HostPage>
        );
      }

      render(<Host />);

      expect(screen.getByText("Reported RUNTIME")).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent(FALLBACK_TEXT);
      expect(onError).toHaveBeenCalledTimes(1);
    });
  });

  describe("a host with a boundary of its own", () => {
    class HostBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
      state: { message: string | null } = { message: null };

      static getDerivedStateFromError(error: unknown) {
        return { message: error instanceof Error ? error.message : "not an error" };
      }

      render() {
        return this.state.message === null ? this.props.children : <p>Boundary of the host: {this.state.message}</p>;
      }
    }

    it("gets the failure when its errorFallback throws what was thrown", () => {
      render(
        <HostBoundary>
          <UIDocumentRenderer
            document={pageWith(hostChart)}
            registry={registryWithBrokenWidget(new Error("The widget of the host failed"))}
            errorFallback={(report: DocumentErrorReport) => {
              throw report.cause;
            }}
          />
        </HostBoundary>,
      );

      expect(screen.getByText("Boundary of the host: The widget of the host failed")).toBeInTheDocument();
    });
  });

  describe("renderUIDocument", () => {
    it("leaves what its one pass throws to its caller", () => {
      const document = documentWith({ id: "note", type: "Text", props: { value: "Note" } }, { version: "2.0" });

      expect(() => renderUIDocument(document)).toThrow(DocumentVersionError);
    });
  });

  describe("on the server", () => {
    it("is thrown to the caller, because React has no error boundaries there", () => {
      const registry = registryWithBrokenWidget(new Error("The widget of the host failed"));

      expect(() => renderToString(<UIDocumentRenderer document={pageWith(hostChart)} registry={registry} />)).toThrow(
        "The widget of the host failed",
      );
    });
  });
});
