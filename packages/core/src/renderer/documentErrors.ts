import { ERROR_CODES, ERROR_CODE_VALUES } from "../errors/errors";

/** A failure of a mounted document, as its host is told about it through `onError`. */
export interface DocumentErrorReport {
  /**
   * A code of the error taxonomy (`spec/semantics/errors.md`): the one the error carries when
   * it carries one, and `RUNTIME` for any other error.
   */
  code: string;
  /** What went wrong, for a log or a developer. It is not text for the person at the screen. */
  message: string;
  /** Where the document failed. */
  source: "render";
  /** What was thrown. */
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
    cause: error,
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
