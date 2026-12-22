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

export function isDataError(value: unknown): value is DataError {
  return value instanceof DataError;
}
