import { Component, type ReactNode } from "react";
import type { UIDLDocument } from "../types";
import { useRuntimeMessages } from "../i18n/runtimeMessagesContext";
import {
  renderFailureReport,
  tellHost,
  type DocumentErrorHandler,
  type DocumentErrorReport,
  type RenderFindings,
} from "./documentErrors";

export interface DocumentErrorBoundaryProps {
  /** The document below. A failure is held against it, and another document gets a try of its own. */
  document: UIDLDocument;
  onError: DocumentErrorHandler | undefined;
  /** What the pass that failed noted about single nodes. Its effects never ran, so it is told from here. */
  findings: RenderFindings;
  /** What is shown in place of a document that failed. `retry` renders the document again. */
  fallback: (report: DocumentErrorReport, retry: () => void) => ReactNode;
  children: ReactNode;
}

interface DocumentErrorBoundaryState {
  failure: DocumentErrorReport | null;
}

/**
 * Keeps what a document throws while it renders away from the page around it: the fallback
 * takes the place of the document, and the host is told through `onError`.
 *
 * The host is told about a failure once for as long as it passes a document with the same
 * `id`. A host that builds its document while it renders passes another object every time,
 * and each of them gets a try. If every try were reported, a host that keeps the report in
 * its state would render, fail and be told without end.
 */
export class DocumentErrorBoundary extends Component<DocumentErrorBoundaryProps, DocumentErrorBoundaryState> {
  state: DocumentErrorBoundaryState = { failure: null };

  /** The failures the host has been told about, and the document they belong to. */
  private told: { documentId: string; failures: Set<string> } | undefined;

  static getDerivedStateFromError(error: unknown): DocumentErrorBoundaryState {
    return { failure: renderFailureReport(error) };
  }

  componentDidCatch(error: unknown): void {
    const failure = this.state.failure ?? renderFailureReport(error);
    const { document, onError, findings } = this.props;

    findings.tell(onError);

    if (this.told?.documentId !== document.id) {
      this.told = { documentId: document.id, failures: new Set() };
    }
    const key = `${failure.code}\n${failure.message}`;
    if (this.told.failures.has(key)) return;
    this.told.failures.add(key);

    tellHost(onError, failure);
  }

  componentDidUpdate(previousProps: DocumentErrorBoundaryProps, previousState: DocumentErrorBoundaryState): void {
    // Another document gets a try of its own. The fallback has to be on screen already: a
    // document that failed in this very update is the one the host has just passed.
    if (this.state.failure !== null && previousState.failure !== null && previousProps.document !== this.props.document) {
      this.setState({ failure: null });
    }
  }

  private readonly retry = (): void => {
    this.told = undefined;
    this.props.findings.forget();
    this.setState({ failure: null });
  };

  render(): ReactNode {
    const { failure } = this.state;
    return failure === null ? this.props.children : this.props.fallback(failure, this.retry);
  }
}

/** What the runtime shows in place of a document that failed, unless the host passes its own. */
export function DocumentErrorFallback() {
  const messages = useRuntimeMessages();
  return (
    <div
      role="alert"
      data-uidl-document-error="true"
      className="rounded border border-red-300 p-4 text-sm text-red-600 dark:border-red-800 dark:text-red-400"
    >
      {messages.documentError}
    </div>
  );
}
