import type { DataAdapter, Query, QueryResult } from "../data/types";
import { withoutEmptyFilters } from "./queryFilters";
import { hasDataErrorCode } from "../data/errors";
import { hasOwn } from "../utils/hasOwn";
import { findPrototypeKey, getByPath } from "./createDocumentState";
import type { DocumentStateStore } from "./createDocumentState";

export interface DataSourceResolver {
  resolve(sourceName: string, config: unknown): unknown;
}

export interface DataSourceContext {
  sources: Record<string, unknown>;
  resolver: DataSourceResolver;
}

export function createInlineArrayResolver(): DataSourceResolver {
  return {
    resolve(_sourceName: string, config: unknown): unknown {
      if (Array.isArray(config)) {
        return config;
      }
      return undefined;
    },
  };
}

// ---------------------------------------------------------------------------
// `$query` data sources — the async half. A `dataSources` entry can be an inline array (handled
// above, synchronously, since forever) or `{ "$query": { collection, filters, sort, ... } }`,
// resolved against a `DataAdapter` by `runDataSources` below. See
// `.notes/plan/01-arsitektur-target.md` §3 for why this exists: it's the seam that lets a
// document ask for filtered/sorted/paginated data without knowing whether the answer comes from
// memory or a real API.
// ---------------------------------------------------------------------------

export interface QueryDataSource {
  $query: {
    collection: string;
    filters?: Array<{ field: string; op: string; value: unknown }>;
    sort?: Array<{ field: string; dir: "asc" | "desc" }>;
    page?: { number?: unknown; size?: unknown };
    search?: unknown;
    fields?: string[];
  };
}

export function isQueryDataSource(value: unknown): value is QueryDataSource {
  return !!value && typeof value === "object" && hasOwn(value, "$query");
}

/**
 * A source is read as `data.<name>` and its envelope is written to `state.$data.<name>`, so its
 * name is part of a state path. A name the state store refuses is therefore not a source at all.
 */
export function isAddressableDataSourceName(name: string): boolean {
  return findPrototypeKey(name) === undefined;
}

/** The `$query` entries of `dataSources` the runtime can address, as `[name, descriptor]` pairs. */
export function queryDataSourceEntries(dataSources: Record<string, unknown> | undefined): Array<[string, QueryDataSource]> {
  if (!dataSources) return [];
  return Object.entries(dataSources).filter(
    (entry): entry is [string, QueryDataSource] => isAddressableDataSourceName(entry[0]) && isQueryDataSource(entry[1]),
  );
}

export interface BindScope {
  state?: Record<string, unknown>;
  session?: Record<string, unknown>;
}

/** Resolves `{"$bind": "state.x"}`/`{"$bind": "session.x"}` leaves anywhere inside a `$query`
 *  descriptor. Deliberately narrower than `RenderNode`'s render-scope `$bind` (no `local.`/
 *  `route.`/`data.`) — a `dataSources` entry is declared at the document level, not inside a
 *  repeated node, so state and session are the only scopes that make sense here. */
function resolveBindDeep(value: unknown, scope: BindScope): unknown {
  if (Array.isArray(value)) return value.map((item) => resolveBindDeep(item, scope));
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (typeof obj.$bind === "string" && Object.keys(obj).length === 1) {
      const path = obj.$bind;
      if (path.startsWith("state.")) return scope.state ? getByPath(scope.state, path.slice("state.".length)) : undefined;
      if (path.startsWith("session.")) return scope.session ? getByPath(scope.session, path.slice("session.".length)) : undefined;
      return undefined;
    }
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(obj)) out[key] = resolveBindDeep(inner, scope);
    return out;
  }
  return value;
}

export function resolveQueryDescriptor(descriptor: QueryDataSource, scope: BindScope): Query {
  return withoutEmptyFilters(resolveBindDeep(descriptor.$query, scope) as Query);
}

export type DataSourceStatus = "idle" | "loading" | "success" | "error";

export interface RunDataSourcesOptions {
  adapter: DataAdapter;
  stateStore: DocumentStateStore;
  session?: Record<string, unknown>;
  /** Cancels the runs of this call. A cancelled run writes nothing more, whatever the adapter rejects it with. */
  signal?: AbortSignal;
}

/** How the run of a source ended: with rows, with an error, or cancelled by its caller. */
export type DataSourceRunOutcome = "success" | "error" | "aborted";

/**
 * One run of one source. A newer run of the source replaces it: its request is aborted, it
 * writes nothing more, and it ends as the newer run ends.
 */
interface SourceRun {
  readonly controller: AbortController;
  readonly outcome: Promise<DataSourceRunOutcome>;
  end(outcome: DataSourceRunOutcome | Promise<DataSourceRunOutcome>): void;
}

/**
 * The latest run of each source, per store the runs write into. Two runs that write
 * `$data.<name>` of the same store are runs of one source, whoever started them: the renderer
 * when a query changes, a `query` action, or a host.
 */
const latestRuns = new WeakMap<DocumentStateStore, Map<string, SourceRun>>();

function latestRunsOf(stateStore: DocumentStateStore): Map<string, SourceRun> {
  let runs = latestRuns.get(stateStore);
  if (!runs) {
    runs = new Map();
    latestRuns.set(stateStore, runs);
  }
  return runs;
}

function startRun(): SourceRun {
  let end: SourceRun["end"] = () => undefined;
  const outcome = new Promise<DataSourceRunOutcome>((resolve) => {
    end = resolve;
  });
  return { controller: new AbortController(), outcome, end };
}

async function runSource(name: string, descriptor: QueryDataSource, options: RunDataSourcesOptions): Promise<DataSourceRunOutcome> {
  const { stateStore, signal } = options;
  if (signal?.aborted) return "aborted";

  const runs = latestRunsOf(stateStore);
  const run = startRun();
  const replaced = runs.get(name);
  runs.set(name, run);
  if (replaced) {
    replaced.end(run.outcome);
    replaced.controller.abort();
  }

  stateStore.setState(`$data.${name}.status`, "loading" satisfies DataSourceStatus);

  const cancel = () => run.controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  let answer: { result: QueryResult } | { error: unknown };
  try {
    const query = resolveQueryDescriptor(descriptor, {
      state: stateStore.getValue() as Record<string, unknown>,
      session: options.session,
    });
    answer = { result: await options.adapter.query(query, run.controller.signal) };
  } catch (error) {
    answer = { error };
  } finally {
    signal?.removeEventListener("abort", cancel);
  }

  // Replaced by a newer run of the source: that run writes, and this one ends as it ends.
  if (runs.get(name) !== run) return run.outcome;
  runs.delete(name);

  // Cancelled by its caller: not a failure, whatever the adapter rejected it with.
  if (run.controller.signal.aborted) {
    run.end("aborted");
  } else if ("result" in answer) {
    stateStore.setState(`$data.${name}.status`, "success" satisfies DataSourceStatus);
    stateStore.setState(`$data.${name}.rows`, answer.result.rows);
    stateStore.setState(`$data.${name}.total`, answer.result.total);
    stateStore.setState(`$data.${name}.error`, null);
    run.end("success");
  } else {
    const { error } = answer;
    stateStore.setState(`$data.${name}.status`, "error" satisfies DataSourceStatus);
    stateStore.setState(
      `$data.${name}.error`,
      hasDataErrorCode(error) ? { code: error.code, message: error.message } : { code: "server", message: String(error) },
    );
    run.end("error");
  }
  return run.outcome;
}

/**
 * Runs every `$query` entry in `dataSources` against `adapter`, writing
 * `state.$data.<name>.{status,rows,total,error}` as each settles. Inline array entries are
 * untouched (they resolve synchronously elsewhere, as they always have). Errors are normalized
 * to `DataError` shape before being written, so a document's `visibility.condition` on
 * `state.$data.<name>.error.code` behaves the same whether the adapter is in-memory, HTTP or a
 * host's own with an error class of its own (`hasDataErrorCode`).
 *
 * `names` (optional, additive) narrows the run to a subset of data-source names — the seam the
 * `query` action uses to re-run one declared `$query` source on demand. When omitted, every
 * `$query` entry runs (the refresh-on-change path).
 *
 * Only the latest run of a source writes. A run of a source replaces the run of the same source
 * that is still waiting for the adapter in the same store, whoever started it: the request of
 * the replaced run is aborted, and an answer it gets anyway is dropped. A run that `signal`
 * cancels writes nothing more and is not a failure, whatever the adapter rejects it with. The
 * promise settles when the run of every source has ended; a replaced run ends as the run that
 * replaced it.
 *
 * A caller that re-invokes this on every state change (as `UIDocumentRenderer` does) must diff
 * the *resolved* query per name against the previous run before calling — this function itself
 * does not debounce or dedupe, so re-running it with an unchanged query re-fetches unconditionally.
 */
export async function runDataSources(
  dataSources: Record<string, unknown> | undefined,
  options: RunDataSourcesOptions,
  names?: Iterable<string>,
): Promise<void> {
  await settleDataSources(dataSources, options, names);
}

/** Runs the sources as `runDataSources` does, and tells how the run of each one ended. */
export async function settleDataSources(
  dataSources: Record<string, unknown> | undefined,
  options: RunDataSourcesOptions,
  names?: Iterable<string>,
): Promise<Record<string, DataSourceRunOutcome>> {
  const wanted = names ? new Set(names) : null;
  const targets = queryDataSourceEntries(dataSources).filter(([name]) => !wanted || wanted.has(name));
  const outcomes = await Promise.all(targets.map(([name, descriptor]) => runSource(name, descriptor, options)));
  return Object.fromEntries(targets.map(([name], index) => [name, outcomes[index]]));
}

/** Serializes the resolved (post-`$bind`) query per `$query` data source, for a caller to diff
 *  against the previous run and decide which entries actually need re-fetching. */
export function serializeResolvedQueries(dataSources: Record<string, unknown> | undefined, scope: BindScope): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, descriptor] of queryDataSourceEntries(dataSources)) {
    out[name] = JSON.stringify(resolveQueryDescriptor(descriptor, scope));
  }
  return out;
}
