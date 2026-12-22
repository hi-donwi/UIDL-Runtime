import { DataError } from "../errors";
import type { DataAdapter, Mutation, Query, QueryResult, RecordMeta } from "../types";

export interface HttpAdapterOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  /**
   * Headers for every request, over the adapter's own `Accept` and `Content-Type`: anything
   * `fetch` takes, or a function that returns it, or a promise of it. The function is called
   * before each request, so a host can send a token it has just refreshed. When it throws,
   * nothing is sent and the call rejects: with the `DataError` it threw, or with the code
   * `network` for anything else.
   *
   * Equal reads that run at the same time share one request (see `dedup`), and so the headers of
   * the first. A host whose user changes makes another adapter.
   */
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
  timeoutMs?: number;
  dedup?: boolean;
}

interface ErrorResponse {
  error?: {
    code?: string;
    message?: string;
    fields?: Record<string, string>;
  };
  title?: string;
  detail?: string;
  invalidParams?: Array<{ name?: string; reason?: string }>;
}

/** The code of a status. One that is not here is `server` from 500 on, and `validation` below. */
const STATUS_TO_CODE: Record<number, DataError["code"]> = {
  400: "validation",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  408: "timeout",
  409: "conflict",
  // The version the caller last read is not the current one: what `InMemoryAdapter` calls a conflict.
  412: "conflict",
  422: "validation",
  429: "rate_limited",
};

/** One request on the network, and how many callers wait for it: equal reads share one. */
interface PendingRequest {
  readonly controller: AbortController;
  readonly answer: Promise<unknown>;
  callers: number;
}

export class HttpAdapter implements DataAdapter {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly headers: HttpAdapterOptions["headers"];
  private readonly timeoutMs: number;
  private readonly dedupEnabled: boolean;
  private readonly inFlight = new Map<string, PendingRequest>();

  constructor(options: HttpAdapterOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    // Native fetch throws "Illegal invocation" in browsers if called detached from its
    // required WindowOrWorkerGlobalScope receiver, so bind rather than reference it bare.
    this.fetchImpl = options.fetchImpl ?? fetch.bind(globalThis);
    this.headers = options.headers;
    this.timeoutMs = options.timeoutMs ?? 15000;
    this.dedupEnabled = options.dedup !== false;
  }

  async query<T = Record<string, unknown>>(query: Query, signal?: AbortSignal): Promise<QueryResult<T>> {
    return this.request<QueryResult<T>>("/query", { method: "POST", body: query, dedup: true }, signal);
  }

  async get<T = Record<string, unknown>>(
    collection: string,
    id: string,
    signal?: AbortSignal,
  ): Promise<{ record: T; meta: RecordMeta } | undefined> {
    return this.request<{ record: T; meta: RecordMeta } | undefined>(
      `/records/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`,
      { method: "GET", allowNotFound: true, dedup: true },
      signal,
    );
  }

  async create<T = Record<string, unknown>>(mutation: Mutation, signal?: AbortSignal): Promise<{ record: T; meta: RecordMeta }> {
    return this.request<{ record: T; meta: RecordMeta }>(
      `/records/${encodeURIComponent(mutation.collection)}`,
      { method: "POST", body: mutation },
      signal,
    );
  }

  async update<T = Record<string, unknown>>(mutation: Mutation, signal?: AbortSignal): Promise<{ record: T; meta: RecordMeta }> {
    if (!mutation.id) throw new DataError("update requires an id", "validation");
    return this.request<{ record: T; meta: RecordMeta }>(
      `/records/${encodeURIComponent(mutation.collection)}/${encodeURIComponent(mutation.id)}`,
      { method: "PATCH", body: mutation },
      signal,
    );
  }

  async remove(collection: string, id: string, signal?: AbortSignal): Promise<void> {
    await this.request<void>(`/records/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`, { method: "DELETE" }, signal);
  }

  async transition<T = Record<string, unknown>>(
    mutation: Mutation & { transition: string },
    signal?: AbortSignal,
  ): Promise<{ record: T; meta: RecordMeta }> {
    if (!mutation.id) throw new DataError("transition requires an id", "validation");
    return this.request<{ record: T; meta: RecordMeta }>(
      `/records/${encodeURIComponent(mutation.collection)}/${encodeURIComponent(mutation.id)}/transition`,
      { method: "POST", body: mutation },
      signal,
    );
  }

  async report<T = unknown>(name: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    return this.request<T>(`/reports/${encodeURIComponent(name)}`, { method: "POST", body: { params }, dedup: true }, signal);
  }

  private async request<T>(
    path: string,
    options: { method: string; body?: unknown; allowNotFound?: boolean; dedup?: boolean },
    signal?: AbortSignal,
  ): Promise<T> {
    if (signal?.aborted) throw abortedError();

    const isRead = options.method === "GET" || options.dedup === true;
    const shouldDedup = this.dedupEnabled && isRead;
    const dedupKey = shouldDedup
      ? `${options.method}:${path}:${options.body !== undefined ? JSON.stringify(options.body) : ""}`
      : null;

    const pending = (dedupKey && this.inFlight.get(dedupKey)) || this.send<T>(path, options, dedupKey);
    const answer = pending.answer as Promise<T>;
    pending.callers += 1;
    if (!signal) return answer;

    return new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        reject(abortedError());
        pending.callers -= 1;
        // The request is cancelled only when nobody waits for it any more, and a read that comes
        // after that must not join it.
        if (pending.callers > 0) return;
        this.forget(dedupKey, pending);
        pending.controller.abort();
      };
      signal.addEventListener("abort", onAbort, { once: true });
      answer.then(
        (val) => {
          signal.removeEventListener("abort", onAbort);
          resolve(val);
        },
        (err) => {
          signal.removeEventListener("abort", onAbort);
          reject(err);
        },
      );
    });
  }

  private send<T>(
    path: string,
    options: { method: string; body?: unknown; allowNotFound?: boolean },
    dedupKey: string | null,
  ): PendingRequest {
    const controller = new AbortController();
    const pending: PendingRequest = { controller, answer: this.executeRequest<T>(path, options, controller), callers: 0 };
    if (dedupKey) {
      this.inFlight.set(dedupKey, pending);
      const forget = () => this.forget(dedupKey, pending);
      pending.answer.then(forget, forget);
    }
    return pending;
  }

  private forget(dedupKey: string | null, pending: PendingRequest): void {
    if (dedupKey && this.inFlight.get(dedupKey) === pending) this.inFlight.delete(dedupKey);
  }

  /** `controller` cancels the request. Its callers abort it, and so does the timeout. */
  private async executeRequest<T>(
    path: string,
    options: { method: string; body?: unknown; allowNotFound?: boolean },
    controller: AbortController,
  ): Promise<T> {
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    try {
      // Headers that are no function are read without waiting: the request goes out within the call.
      const given = typeof this.headers === "function" ? await untilAborted(this.headers(), controller.signal) : this.headers;

      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: options.method,
        headers: requestHeaders(given, options.body !== undefined),
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
      });

      if (options.allowNotFound && response.status === 404) return undefined as T;
      if (!response.ok) throw await toDataError(response);
      if (response.status === 204) return undefined as T;
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof DataError) throw error;
      if (controller.signal.aborted && !timedOut) throw abortedError();
      if (timedOut || (error instanceof DOMException && error.name === "AbortError")) {
        throw new DataError("HTTP request timed out", "timeout");
      }
      throw new DataError(error instanceof Error ? error.message : "HTTP request failed", "network");
    } finally {
      clearTimeout(timeout);
    }
  }
}

/**
 * The adapter's own headers and those of the host, which win whatever the case of their names.
 * They are a plain object, and one the host gave keeps its names as written, because a
 * `fetchImpl` may spread them into headers of its own: a `Headers` object spreads to nothing.
 */
function requestHeaders(given: HeadersInit | undefined, hasBody: boolean): Record<string, string> {
  const normalized = new Headers(given);
  const isPlainObject = given !== undefined && !(Symbol.iterator in given);
  return {
    ...(normalized.has("Accept") ? {} : { Accept: "application/json" }),
    ...(!hasBody || normalized.has("Content-Type") ? {} : { "Content-Type": "application/json" }),
    ...(isPlainObject ? (given as Record<string, string>) : Object.fromEntries(normalized)),
  };
}

function abortedError(): DataError {
  return new DataError("HTTP request was aborted", "network");
}

/** Settles as `work` does, or rejects when `signal` aborts first: a host's function cannot be cancelled. */
function untilAborted<T>(work: T | Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve(work)
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", onAbort));
  });
}

async function toDataError(response: Response): Promise<DataError> {
  let parsed: ErrorResponse | undefined;
  try {
    parsed = (await response.json()) as ErrorResponse;
  } catch {
    parsed = undefined;
  }
  const code = STATUS_TO_CODE[response.status] ?? (response.status >= 500 ? "server" : "validation");

  const fields: Record<string, string> = { ...(parsed?.error?.fields ?? {}) };
  if (Array.isArray(parsed?.invalidParams)) {
    for (const p of parsed.invalidParams) {
      if (p.name && p.reason) {
        fields[p.name] = p.reason;
      }
    }
  }

  const message =
    parsed?.error?.message ??
    parsed?.detail ??
    parsed?.title ??
    `HTTP ${response.status}`;

  const hasFields = Object.keys(fields).length > 0;
  return new DataError(message, code, hasFields ? fields : undefined);
}

export function createHttpAdapter(options: HttpAdapterOptions): HttpAdapter {
  return new HttpAdapter(options);
}
