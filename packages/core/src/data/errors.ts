import { hasOwn } from "../utils/hasOwn";

/**
 * A single failure shape both `InMemoryAdapter` and `HttpAdapter` are required to raise for the
 * same situation (record missing, bad input, stale version, no permission, network/timeout, or
 * server fault). A document/host that branches on `.code` behaves identically no matter which
 * adapter is wired in — that's the whole point of the seam: switching mock → HTTP must not
 * surface a failure mode the UI has never seen.
 *
 * `unauthorized` (nobody is signed in, or the session is over) and `rate_limited` (too many
 * requests, try later) are the two a backend answers and `InMemoryAdapter` never raises.
 *
 * More codes may be added in a minor version, so a host that maps codes keeps a default for the
 * ones it does not know.
 */
export type DataErrorCode =
  | "not_found"
  | "validation"
  | "conflict"
  | "unauthorized"
  | "forbidden"
  | "rate_limited"
  | "network"
  | "timeout"
  | "server";

export class DataError extends Error {
  readonly code: DataErrorCode;
  /** Per-field messages, e.g. from server-side validation — maps directly to `state.formErrors.*`. */
  readonly fields?: Record<string, string>;

  constructor(message: string, code: DataErrorCode, fields?: Record<string, string>) {
    super(message);
    this.name = "DataError";
    this.code = code;
    this.fields = fields;
  }
}

/**
 * Whether `value` is an instance of this package's `DataError`, whose `fields` a host may then
 * read. An error of another package's class is none, also when a document gets its code.
 */
export function isDataError(value: unknown): value is DataError {
  return value instanceof DataError;
}

/** Every `DataErrorCode`, to look a code up in. A code missing here does not compile. */
const DATA_ERROR_CODES: Record<DataErrorCode, true> = {
  not_found: true,
  validation: true,
  conflict: true,
  unauthorized: true,
  forbidden: true,
  rate_limited: true,
  network: true,
  timeout: true,
  server: true,
};

/**
 * Whether a document gets the code and the message of `error` as they are. It does for a
 * `DataError`, and for any `Error` whose `code` is a `DataErrorCode`: an adapter from a package
 * that does not import the runtime, or that loaded a second copy of it, throws a class of its own.
 * An error with another code, such as the `ECONNREFUSED` of Node, is a `server` error to a document.
 */
export function hasDataErrorCode(error: unknown): error is Error & { readonly code: DataErrorCode } {
  if (error instanceof DataError) return true;
  if (!(error instanceof Error) || !("code" in error)) return false;
  return typeof error.code === "string" && hasOwn(DATA_ERROR_CODES, error.code);
}
