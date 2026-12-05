import type { ActionReport } from "../actions/interpreter";
import { ERROR_CODES, ERROR_CODE_VALUES } from "../errors/errors";
import type { Action } from "../types/actions";

/** A failure of a mounted document, as its host is told about it through `onError`. */
export interface DocumentErrorReport {
  /**
   * A code of the error taxonomy (`spec/semantics/errors.md`). For what was thrown, and for
   * an action that failed, it is the code the error carries when it carries one of the
   * taxonomy, and `RUNTIME` for any other error.
   */
  code: string;
  /** What went wrong, for a log or a developer. It is not text for the person at the screen. */
  message: string;
  /** Where the document failed: while it rendered, or in an action that an event ran. */
  source: "render" | "action";
  /**
   * Whether the document is off the screen. `true`: the error fallback has taken its place.
   * `false`: the document is shown without the part that failed.
   */
  fatal: boolean;
  /** The node that could not be rendered, when the failure is that of one node. */
  nodeId?: string;
  /**
   * The action that failed: the whole action an event ran, which may be a sequence, or the
   * `onSuccess` or `onError` of an action that has settled.
   */
  action?: Action;
  /** What was thrown, for a failure the runtime caught while the document rendered. */
  cause?: unknown;
}

export type DocumentErrorHandler = (report: DocumentErrorReport) => void;

const TAXONOMY_CODES: ReadonlySet<string> = new Set(ERROR_CODE_VALUES);

function taxonomyCodeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && TAXONOMY_CODES.has(code) ? code : undefined;
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "A value that is not an error was thrown";
}

/** The report of what a render pass threw. */
export function renderFailureReport(error: unknown): DocumentErrorReport {
  return {
    code: taxonomyCodeOf(error) ?? ERROR_CODES.RUNTIME,
    message: messageOf(error),
    source: "render",
    fatal: true,
    cause: error,
  };
}

/**
 * The report of an action that failed when an event ran it. The document is still on screen.
 * `ActionInterpreter.run` gives an error without a code the code `ACTION_FAILED`, which the
 * taxonomy does not hold, so the host reads `RUNTIME` for it.
 */
export function actionFailureReport(report: ActionReport): DocumentErrorReport {
  return {
    code: taxonomyCodeOf(report.error) ?? ERROR_CODES.RUNTIME,
    message: report.error?.message ?? "The action failed",
    source: "action",
    fatal: false,
    action: report.action,
  };
}

/**
 * Tells the host about a failure. What the host's function throws stays with it: a report
 * must not become the next failure, least of all while React commits the fallback.
 */
export function tellHost(onError: DocumentErrorHandler | undefined, report: DocumentErrorReport): void {
  if (!onError) return;
  try {
    onError(report);
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      console.error("[uidl-runtime] onError threw while it was told about a failure of the document:", error);
    }
  }
}

/**
 * What a render pass notes about the nodes it cannot render. A pass must not call the host,
 * because React is rendering, and a pass may be thrown away. So the pass only takes note, and
 * the host is told after the commit: once per finding for as long as it passes a document
 * with the same `id`, since a document renders again on every change of its state.
 */
export class RenderFindings {
  /** The pass that began last: the document it renders, the handler it was given, and what it has noted so far. */
  private passDocumentId: string | undefined;
  private passOnError: DocumentErrorHandler | undefined;
  private readonly noted = new Map<string, DocumentErrorReport>();

  /** What the host has been told, and of which document. Both change after a commit only. */
  private toldDocumentId: string | undefined;
  private readonly told = new Set<string>();

  /** Starts a pass over the document. What an earlier pass noted and nobody was told is dropped. */
  begin(documentId: string, onError?: DocumentErrorHandler): void {
    this.passDocumentId = documentId;
    this.passOnError = onError;
    this.noted.clear();
  }

  /**
   * Tells the handler of the pass that began last what has been noted, if anything. A node of a
   * mounted document calls it after it commits: a node renders again on its own when what it
   * shows changes (ADR-0019), and the next pass of the document would drop what it noted.
   */
  readonly flush = (): void => {
    if (this.noted.size > 0) this.tell(this.passOnError);
  };

  readonly note = (report: DocumentErrorReport): void => {
    const key = `${report.code}\n${report.nodeId ?? ""}\n${report.message}`;
    if (this.passDocumentId === this.toldDocumentId && this.told.has(key)) return;
    this.noted.set(key, report);
  };

  /** Tells the host what the pass that began last has noted. */
  tell(onError: DocumentErrorHandler | undefined): void {
    if (this.passDocumentId !== this.toldDocumentId) {
      this.toldDocumentId = this.passDocumentId;
      this.told.clear();
    }

    const findings = [...this.noted];
    this.noted.clear();
    for (const [key, report] of findings) {
      this.told.add(key);
      tellHost(onError, report);
    }
  }

  /** Forgets what the host was told, so that another try of the document is reported anew. */
  forget(): void {
    this.told.clear();
  }
}
