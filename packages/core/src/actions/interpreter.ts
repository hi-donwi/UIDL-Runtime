import { ERROR_CODES } from "../errors/errors";
import type {
  Action,
  CommandActionConfig,
  CommandHandler,
  CommandRequest,
  CommandResponse,
  DownloadActionConfig,
  DownloadHandler,
  DownloadRequest,
  DownloadResponse,
  MutationActionConfig,
  MutationHandler,
  MutationRequest,
  MutationResponse,
  QueryActionConfig,
  QueryResponse,
} from "../types/actions";
import type { DocumentStateStore } from "../state/createDocumentState";
import { findPrototypeKey, getByPath } from "../state/createDocumentState";
import { isAddressableDataSourceName, isQueryDataSource, runDataSources } from "../state/dataSources";
import type { DataAdapter } from "../data/types";
import { evaluate, type RenderScope } from "../expr/evaluate";
import { hasOwn } from "../utils/hasOwn";
import { createEventBus } from "./eventBus";

/**
 * Resolves `{"$bind": "event"}` (the whole eventValue) or `{"$bind": "event.<path>"}` (a field
 * within it) — the mechanism a DataTable row action uses to reach its own row's data, e.g.
 * `{"navigate": {"route": {"$bind": "event.route"}}}` where each row carries its own `route`
 * field. Unrelated to the render-time `local.*`/`state.*` bindings in expr/evaluate.ts — those
 * resolve against render scope, this resolves against the second `execute()` argument.
 */
function resolveEventBind(bindPath: string, eventValue: unknown): unknown {
  if (bindPath === "event") return eventValue;
  if (bindPath.startsWith("event.") && eventValue && typeof eventValue === "object") {
    return getByPath(eventValue as Record<string, unknown>, bindPath.slice("event.".length));
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type KeysOfUnion<T> = T extends unknown ? keyof T : never;

/** The key that names an action's kind, e.g. `setState`. */
type ActionKind = KeysOfUnion<Action>;

/** True when `action` itself holds `kind`. An inherited key never selects a handler. */
function isActionOfKind<Kind extends ActionKind>(action: Action, kind: Kind): action is Extract<Action, Record<Kind, unknown>> {
  return hasOwn(action, kind);
}

/** True when `value` is an object that itself holds `marker` (`$bind` or `$expr`). */
function hasMarker(value: unknown, marker: "$bind" | "$expr"): value is object {
  return typeof value === "object" && value !== null && hasOwn(value, marker);
}

function describeAction(action: unknown): string {
  if (isRecord(action) && typeof action.type === "string") {
    return JSON.stringify(action);
  }
  if (isRecord(action)) {
    const key = Object.keys(action)[0];
    if (key) return `key "${key}"`;
  }
  return `value of kind ${typeof action}`;
}

/**
 * Raised when an action matches none of the known vocabulary — see `ActionInterpreter.run`.
 * The stable code (`UNKNOWN_ACTION`) is what the error pipeline and conformance cases assert.
 */
class UnknownActionError extends Error {
  readonly code = ERROR_CODES.UNKNOWN_ACTION;

  constructor(action: unknown) {
    super(
      `Action execution failed: no handler for ${describeAction(action)}. The action vocabulary is fixed: sequence, if, setState, navigate, api, mutate, command, download, query, showSnackbar, showDialog, validate.`,
    );
    this.name = "UnknownActionError";
  }
}

/**
 * Raised when an action names a state path a document may not write: the runtime-owned `$data`
 * envelope, a path through an object's prototype, or a value that is not a path at all.
 * The query runner still writes that envelope through `DocumentStateStore.setState`.
 */
class InvalidStateError extends Error {
  readonly code = ERROR_CODES.INVALID_STATE;

  constructor(detail: string) {
    super(`Action execution failed: ${detail}`);
    this.name = "InvalidStateError";
  }
}

/** True when a state path written by a document names the reserved query envelope. */
export function isReservedDataEnvelopePath(path: string): boolean {
  const normalized = path.startsWith("state.") ? path.slice("state.".length) : path;
  return normalized === "$data" || normalized.startsWith("$data.");
}

/** Throws `INVALID_STATE` unless `path` is a state path a document may write. `field` names it in the report. */
function assertDocumentWritablePath(field: string, path: unknown): asserts path is string {
  if (typeof path !== "string" || path.length === 0) {
    throw new InvalidStateError(`${field} must be a non-empty state path.`);
  }
  if (isReservedDataEnvelopePath(path)) {
    throw new InvalidStateError(
      `${field} "${path}" targets the reserved $data envelope. Documents may read state.$data.* but must not write it.`,
    );
  }
  const prototypeKey = findPrototypeKey(path);
  if (prototypeKey !== undefined) {
    throw new InvalidStateError(
      `${field} "${path}" names "${prototypeKey}", which addresses an object's prototype, not a value in the model.`,
    );
  }
}

/**
 * Checks the optional path fields of an action. Called before the action writes anything or
 * reaches the host, so a refused path is reported by `run` and leaves no business write behind
 * it. An absent field is one the action does not write.
 */
function assertWritablePathFields<Config extends object>(
  kind: string,
  config: Config,
  fields: ReadonlyArray<keyof Config & string>,
): void {
  for (const field of fields) {
    const path: unknown = config[field];
    if (path === undefined || path === null || path === "") continue;
    assertDocumentWritablePath(`${kind}.${field}`, path);
  }
}

function isBoundActionValue(value: unknown): value is { $bind: string } {
  return isRecord(value) && hasOwn(value, "$bind") && typeof value.$bind === "string";
}

function isExprActionValue(value: unknown): value is { $expr: unknown } {
  return isRecord(value) && hasOwn(value, "$expr");
}

function resolveActionValue(value: unknown, eventValue: unknown, scope: RenderScope): unknown {
  if (isBoundActionValue(value)) {
    return resolveEventBind(value.$bind, eventValue);
  }
  if (isExprActionValue(value)) {
    return evaluate(value.$expr, scope);
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveActionValue(item, eventValue, scope));
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, resolveActionValue(item, eventValue, scope)]),
    );
  }
  return value;
}

function requireResolvedString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`"${field}" must resolve to a non-empty string`);
  }
  return value;
}

function optionalResolvedString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  return requireResolvedString(value, field);
}

function optionalResolvedId(value: unknown, field: string): string | number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") {
    if (value.length === 0) throw new Error(`"${field}" must resolve to a non-empty string or number`);
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value)) return value;
  throw new Error(`"${field}" must resolve to a non-empty string or finite number`);
}

function optionalResolvedNumber(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  throw new Error(`"${field}" must resolve to a finite number`);
}

function optionalResolvedRecord(value: unknown, field: string): Record<string, unknown> | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) throw new Error(`"${field}" must resolve to an object`);
  return value;
}

function getStringRecord(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value);
  if (!entries.every(([, item]) => typeof item === "string")) return undefined;
  return Object.fromEntries(entries) as Record<string, string>;
}

function normalizeMutationError(error: unknown): { message: string; code?: string; fields?: Record<string, string> } {
  const message = error instanceof Error ? error.message : "Mutation failed";
  if (!isRecord(error)) return { message };
  const code = typeof error.code === "string" ? error.code : undefined;
  const fields = getStringRecord(error.fields);
  return { message, code, fields };
}

const API_TIMEOUT_MS = 15000;
const DEFAULT_API_MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // 5MB
const DEFAULT_API_MAX_CONCURRENT_CALLS = 6;

/**
 * A list of allowed hostnames (exact match, or `*.example.com` for subdomains), or a predicate
 * for more advanced matching. `api` actions refuse to run unless this is provided — see
 * `ActionInterpreter`'s `apiAllowlist` handling for why the default is fail-closed, not open.
 */
export type ApiAllowlist = string[] | ((url: URL) => boolean);

export interface ActionContext {
  stateStore?: DocumentStateStore;
  session?: Record<string, unknown>;
  route?: Record<string, unknown>;
  data?: Record<string, unknown>;
  eventBus?: ReturnType<typeof createEventBus>;
  mutationHandler?: MutationHandler;
  commandHandler?: CommandHandler;
  downloadHandler?: DownloadHandler;
  /**
   * The document's declared `dataSources`, passed so the `query` action can re-run one `$query`
   * source on demand. Always set when constructed through `createRenderContext`.
   */
  dataSources?: Record<string, unknown>;
  /** The host `DataAdapter` used to actually resolve `$query` sources on `query` actions. */
  dataAdapter?: DataAdapter;
  apiAllowlist?: ApiAllowlist;
  /** Max `api` response body size in bytes before the request is aborted. Default 5MB. */
  apiMaxResponseBytes?: number;
  /**
   * Max number of `api` actions this interpreter runs concurrently; further calls fail fast
   * instead of queueing, so a document that fires many `api` actions at once (e.g. one per row
   * of a `repeat`) can't hammer an allowlisted host or exhaust client connections. Default 6.
   */
  apiMaxConcurrentCalls?: number;
}

/**
 * The part of an `ActionContext` that a host may change while an interpreter lives. The event
 * bus and the state store are not in it: they belong to the interpreter from its creation.
 */
export type ActionHostContext = Omit<ActionContext, "eventBus" | "stateStore">;

/** The stable failure code for a rejected action; only `UNKNOWN_ACTION` is guaranteed by v1. */
export interface ActionErrorReport {
  code: string;
  message: string;
}

/** The outcome of `ActionInterpreter.run` — observable without relying on the console. */
export interface ActionReport {
  ok: boolean;
  action: Action;
  error?: ActionErrorReport;
}

function isHostAllowed(host: string, allowlist: string[]): boolean {
  return allowlist.some((entry) => {
    if (entry.startsWith("*.")) {
      const suffix = entry.slice(1); // ".example.com"
      return host === entry.slice(2) || host.endsWith(suffix);
    }
    return host === entry;
  });
}

export class ActionInterpreter {
  private readonly stateStore?: DocumentStateStore;
  private readonly eventBus: ReturnType<typeof createEventBus>;
  private route: Record<string, unknown> = {};
  private session: Record<string, unknown> = {};
  private data: Record<string, unknown> = {};
  private mutationHandler?: MutationHandler;
  private commandHandler?: CommandHandler;
  private downloadHandler?: DownloadHandler;
  private dataSources?: Record<string, unknown>;
  private dataAdapter?: DataAdapter;
  private apiAllowlist?: ApiAllowlist;
  private apiMaxResponseBytes = DEFAULT_API_MAX_RESPONSE_BYTES;
  private apiMaxConcurrentCalls = DEFAULT_API_MAX_CONCURRENT_CALLS;
  private inFlightApiCalls = 0;

  constructor(context: ActionContext = {}) {
    this.stateStore = context.stateStore;
    this.eventBus = context.eventBus ?? createEventBus();
    this.updateContext(context);
  }

  /**
   * Replaces the host's side of the context: session, route, data, handlers, data sources and
   * `api` limits. A field that is left out goes back to its default, as in the constructor.
   *
   * The event bus and the state store stay the ones the interpreter was created with, so an
   * action that is still running reports to the same listeners and writes its result to the
   * store it started on. The count of `api` calls in flight is kept as well.
   */
  updateContext(context: ActionHostContext): void {
    this.route = context.route ?? {};
    this.session = context.session ?? {};
    this.data = context.data ?? {};
    this.mutationHandler = context.mutationHandler;
    this.commandHandler = context.commandHandler;
    this.downloadHandler = context.downloadHandler;
    this.dataSources = context.dataSources;
    this.dataAdapter = context.dataAdapter;
    this.apiAllowlist = context.apiAllowlist;
    this.apiMaxResponseBytes = context.apiMaxResponseBytes ?? DEFAULT_API_MAX_RESPONSE_BYTES;
    this.apiMaxConcurrentCalls = context.apiMaxConcurrentCalls ?? DEFAULT_API_MAX_CONCURRENT_CALLS;
  }

  getEventBus(): ReturnType<typeof createEventBus> {
    return this.eventBus;
  }

  execute(action: Action, eventValue?: unknown): void {
    const report = this.run(action, eventValue);
    if (!report.ok && process.env.NODE_ENV !== "production") {
      console.warn("[uidl-runtime] Action execution failed:", report.error, action);
    }
  }

  /**
   * Run an action without swallowing the result. Unlike `execute` (which only warns in dev),
   * `run` returns a report callers — and the conformance harness — can assert on. Failures
   * raised synchronously carry a stable `code` (`UNKNOWN_ACTION`, or `ACTION_FAILED` for any
   * other handler error); asynchronous failures (mutate/command/api) still go through their
   * eventBus responses and are not part of this report.
   */
  run(action: Action, eventValue?: unknown): ActionReport {
    try {
      this.executeAction(action, eventValue);
      return { ok: true, action };
    } catch (error) {
      return {
        ok: false,
        action,
        error: {
          code: isRecord(error) && typeof error.code === "string" ? error.code : "ACTION_FAILED",
          message: error instanceof Error ? error.message : String(error),
        },
      };
    }
  }

  private executeAction(action: Action, eventValue?: unknown): void {
    if (isActionOfKind(action, "sequence")) {
      for (const seqAction of action.sequence) {
        this.executeAction(seqAction, eventValue);
      }
      return;
    }

    if (isActionOfKind(action, "if")) {
      const { condition, then: thenAction, else: elseAction } = action.if;
      const scope = this.buildScope();
      const result = Boolean(evaluate(condition, scope));
      if (result && thenAction) {
        this.executeAction(thenAction, eventValue);
      } else if (!result && elseAction) {
        this.executeAction(elseAction, eventValue);
      }
      return;
    }

    if (isActionOfKind(action, "setState")) {
      const { path, value } = action.setState;
      assertDocumentWritablePath("setState.path", path);
      const scope = this.buildScope();
      let resolvedValue: unknown;

      if (hasMarker(value, "$bind")) {
        resolvedValue = resolveEventBind((value as { $bind: string }).$bind, eventValue);
      } else if (value === null && eventValue !== undefined) {
        // The documented convention for form-widget onChange (README's "Two-way form binding"):
        // `value: null` is an explicit placeholder meaning "use whatever the change event
        // produced." A literal, non-null value (e.g. a row action's `value: "archived"`) must
        // win over eventValue instead of being silently discarded — eventValue is only an
        // implicit fallback for the null-placeholder convention, not a blanket override.
        resolvedValue = eventValue;
      } else if (hasMarker(value, "$expr")) {
        resolvedValue = evaluate((value as { $expr: unknown }).$expr, scope);
      } else {
        resolvedValue = value;
      }

      this.stateStore?.setState(path, resolvedValue);
      return;
    }

    if (isActionOfKind(action, "navigate")) {
      const { route: routeValue } = action.navigate;
      let resolvedRoute: unknown;
      if (hasMarker(routeValue, "$bind")) {
        resolvedRoute = resolveEventBind((routeValue as { $bind: string }).$bind, eventValue);
      } else {
        const scope = this.buildScope();
        resolvedRoute = hasMarker(routeValue, "$expr")
          ? evaluate((routeValue as { $expr: unknown }).$expr, scope)
          : routeValue;
      }
      if (typeof resolvedRoute === "string") {
        this.eventBus.emit("route-change", resolvedRoute);
      } else if (typeof resolvedRoute === "object" && resolvedRoute !== null) {
        this.eventBus.emit("route-change", resolvedRoute);
      }
      return;
    }

    if (isActionOfKind(action, "api")) {
      this.executeApi(action.api);
      return;
    }

    if (isActionOfKind(action, "mutate")) {
      this.executeMutation(action.mutate, eventValue);
      return;
    }

    if (isActionOfKind(action, "command")) {
      this.executeCommand(action.command, eventValue);
      return;
    }

    if (isActionOfKind(action, "download")) {
      this.executeDownload(action.download, eventValue);
      return;
    }

    if (isActionOfKind(action, "query")) {
      this.executeQuery(action.query, eventValue);
      return;
    }

    if (isActionOfKind(action, "showSnackbar")) {
      const { message, duration } = action.showSnackbar;
      this.eventBus.emit("snackbar", { message, duration: duration ?? 3000 });
      return;
    }

    if (isActionOfKind(action, "showDialog")) {
      this.eventBus.emit("dialog", action.showDialog);
      return;
    }

    if (isActionOfKind(action, "validate")) {
      this.eventBus.emit("validate", action.validate);
      return;
    }

    throw new UnknownActionError(action);
  }

  private executeMutation(config: MutationActionConfig, eventValue?: unknown): void {
    assertWritablePathFields("mutate", config, ["statusPath", "errorPath", "fieldErrorsPath", "resultPath"]);
    if (config.statusPath) this.stateStore?.setState(config.statusPath, "loading");
    if (config.errorPath) this.stateStore?.setState(config.errorPath, undefined);
    if (config.fieldErrorsPath) this.stateStore?.setState(config.fieldErrorsPath, {});
    void this.runMutation(config, eventValue);
  }

  private async runMutation(config: MutationActionConfig, eventValue?: unknown): Promise<void> {
    let request: MutationRequest | undefined;
    try {
      request = this.buildMutationRequest(config, eventValue);
      if (!this.mutationHandler) {
        throw new Error(
          '"mutate" actions are disabled by default - pass mutationHandler to ActionInterpreter/renderUIDocument/UIDocumentRenderer to handle business writes',
        );
      }

      const data = await this.mutationHandler(request);
      if (config.resultPath) this.stateStore?.setState(config.resultPath, data);
      if (config.errorPath) this.stateStore?.setState(config.errorPath, undefined);
      if (config.fieldErrorsPath) this.stateStore?.setState(config.fieldErrorsPath, {});
      if (config.statusPath) this.stateStore?.setState(config.statusPath, "success");

      const response: MutationResponse = { success: true, request, data };
      this.eventBus.emit("mutation-response", response);
      if (config.onSuccess) {
        this.executeAction(config.onSuccess, data);
      }
    } catch (error) {
      const normalized = normalizeMutationError(error);
      if (config.statusPath) this.stateStore?.setState(config.statusPath, "error");
      if (config.errorPath) this.stateStore?.setState(config.errorPath, normalized.message);
      if (config.fieldErrorsPath) this.stateStore?.setState(config.fieldErrorsPath, normalized.fields ?? {});

      const response: MutationResponse = {
        success: false,
        ...(request ? { request } : {}),
        error: normalized.message,
        ...(normalized.code ? { code: normalized.code } : {}),
        ...(normalized.fields ? { fields: normalized.fields } : {}),
      };
      this.eventBus.emit("mutation-response", response);
      this.eventBus.emit("snackbar", { message: normalized.message, duration: 5000 });
      if (config.onError) {
        this.executeAction(config.onError, response);
      }
    }
  }

  private buildMutationRequest(config: MutationActionConfig, eventValue?: unknown): MutationRequest {
    const scope = this.buildScope();
    const request: MutationRequest = {
      operation: config.operation,
      collection: requireResolvedString(
        resolveActionValue(config.collection, eventValue, scope),
        "mutate.collection",
      ),
    };

    const id = optionalResolvedId(resolveActionValue(config.id, eventValue, scope), "mutate.id");
    if (id !== undefined) request.id = id;

    const payload = optionalResolvedRecord(resolveActionValue(config.payload, eventValue, scope), "mutate.payload");
    if (payload !== undefined) request.payload = payload;

    const transition = optionalResolvedString(
      resolveActionValue(config.transition, eventValue, scope),
      "mutate.transition",
    );
    if (transition !== undefined) request.transition = transition;

    const version = optionalResolvedNumber(resolveActionValue(config.version, eventValue, scope), "mutate.version");
    if (version !== undefined) request.version = version;

    if (
      (config.operation === "update" || config.operation === "delete" || config.operation === "transition") &&
      request.id === undefined
    ) {
      throw new Error(`"mutate.${config.operation}" requires an id`);
    }
    if (config.operation === "transition" && !request.transition) {
      throw new Error('"mutate.transition" actions require a transition name');
    }

    return request;
  }

  private executeCommand(config: CommandActionConfig, eventValue?: unknown): void {
    assertWritablePathFields("command", config, ["statusPath", "errorPath", "resultPath"]);
    if (config.statusPath) this.stateStore?.setState(config.statusPath, "loading");
    if (config.errorPath) this.stateStore?.setState(config.errorPath, undefined);
    void this.runCommand(config, eventValue);
  }

  private async runCommand(config: CommandActionConfig, eventValue?: unknown): Promise<void> {
    let request: CommandRequest | undefined;
    try {
      request = this.buildCommandRequest(config, eventValue);
      if (!this.commandHandler) {
        throw new Error(
          '"command" actions are disabled by default - pass commandHandler to ActionInterpreter/renderUIDocument/UIDocumentRenderer to handle host commands',
        );
      }

      const data = await this.commandHandler(request);
      if (config.resultPath) this.stateStore?.setState(config.resultPath, data);
      if (config.errorPath) this.stateStore?.setState(config.errorPath, undefined);
      if (config.statusPath) this.stateStore?.setState(config.statusPath, "success");

      const response: CommandResponse = { success: true, request, data };
      this.eventBus.emit("command-response", response);
      if (config.onSuccess) {
        this.executeAction(config.onSuccess, data);
      }
    } catch (error) {
      const normalized = normalizeMutationError(error);
      if (config.statusPath) this.stateStore?.setState(config.statusPath, "error");
      if (config.errorPath) this.stateStore?.setState(config.errorPath, normalized.message);

      const response: CommandResponse = {
        success: false,
        ...(request ? { request } : {}),
        error: normalized.message,
        ...(normalized.code ? { code: normalized.code } : {}),
        ...(normalized.fields ? { fields: normalized.fields } : {}),
      };
      this.eventBus.emit("command-response", response);
      this.eventBus.emit("snackbar", { message: normalized.message, duration: 5000 });
      if (config.onError) {
        this.executeAction(config.onError, response);
      }
    }
  }

  private buildCommandRequest(config: CommandActionConfig, eventValue?: unknown): CommandRequest {
    const scope = this.buildScope();
    const request: CommandRequest = {
      name: requireResolvedString(
        resolveActionValue(config.name, eventValue, scope),
        "command.name",
      ),
    };
    const payload = optionalResolvedRecord(resolveActionValue(config.payload, eventValue, scope), "command.payload");
    if (payload !== undefined) request.payload = payload;
    return request;
  }

  private executeDownload(config: DownloadActionConfig, eventValue?: unknown): void {
    assertWritablePathFields("download", config, ["statusPath", "errorPath", "resultPath"]);
    if (config.statusPath) this.stateStore?.setState(config.statusPath, "loading");
    if (config.errorPath) this.stateStore?.setState(config.errorPath, undefined);
    void this.runDownload(config, eventValue);
  }

  private async runDownload(config: DownloadActionConfig, eventValue?: unknown): Promise<void> {
    let request: DownloadRequest | undefined;
    try {
      request = this.buildDownloadRequest(config, eventValue);
      if (!this.downloadHandler) {
        throw new Error(
          '"download" actions are disabled by default - pass downloadHandler to ActionInterpreter/renderUIDocument/UIDocumentRenderer to handle host downloads',
        );
      }

      const data = await this.downloadHandler(request);
      if (config.resultPath) this.stateStore?.setState(config.resultPath, data);
      if (config.errorPath) this.stateStore?.setState(config.errorPath, undefined);
      if (config.statusPath) this.stateStore?.setState(config.statusPath, "success");

      const response: DownloadResponse = { success: true, request, data };
      this.eventBus.emit("download-response", response);
      if (config.onSuccess) {
        this.executeAction(config.onSuccess, data);
      }
    } catch (error) {
      const normalized = normalizeMutationError(error);
      if (config.statusPath) this.stateStore?.setState(config.statusPath, "error");
      if (config.errorPath) this.stateStore?.setState(config.errorPath, normalized.message);

      const response: DownloadResponse = {
        success: false,
        ...(request ? { request } : {}),
        error: normalized.message,
        ...(normalized.code ? { code: normalized.code } : {}),
        ...(normalized.fields ? { fields: normalized.fields } : {}),
      };
      this.eventBus.emit("download-response", response);
      this.eventBus.emit("snackbar", { message: normalized.message, duration: 5000 });
      if (config.onError) {
        this.executeAction(config.onError, response);
      }
    }
  }

  private buildDownloadRequest(config: DownloadActionConfig, eventValue?: unknown): DownloadRequest {
    const scope = this.buildScope();
    const request: DownloadRequest = {
      url: requireResolvedString(resolveActionValue(config.url, eventValue, scope), "download.url"),
    };
    const filename = optionalResolvedString(
      resolveActionValue(config.filename, eventValue, scope),
      "download.filename",
    );
    if (filename !== undefined) request.filename = filename;
    return request;
  }

  private executeQuery(config: QueryActionConfig, eventValue?: unknown): void {
    void this.runQuery(config, eventValue);
  }

  /**
   * Re-runs one declared `$query` data source on demand (the refresh seam behind `query` actions).
   * Results land in `state.$data.<target>.{status,rows,total,error}` via the shared
   * `runDataSources` runner — the same shape as the renderer's mount/refresh loop, so a widget
   * bound to `$data.<target>.rows` sees no difference between a mount fetch, a params-change
   * refetch, and an explicit `query` action. Fail-closed: no adapter, no store, or a target that
   * is not a declared `$query` source is a reported failure, never a silent no-op.
   */
  private async runQuery(config: QueryActionConfig, eventValue?: unknown): Promise<void> {
    const respond = (response: QueryResponse) => {
      this.eventBus.emit("query-response", response);
      if (!response.success) {
        this.eventBus.emit("snackbar", { message: response.error ?? 'Unknown "query" failure', duration: 5000 });
      }
    };

    try {
      const scope = this.buildScope();
      const target = resolveActionValue(config.target, eventValue, scope);
      if (typeof target !== "string" || target.length === 0) {
        throw new Error('"query" action requires a non-empty target string');
      }

      if (!this.stateStore) {
        throw new Error('"query" action requires a state store to write results into');
      }
      if (!this.dataSources || !isAddressableDataSourceName(target) || !isQueryDataSource(this.dataSources[target])) {
        throw new Error(`"query" action target "${target}" is not a declared $query data source`);
      }
      if (!this.dataAdapter) {
        throw new Error('"query" actions are disabled by default - pass dataAdapter to ActionInterpreter/renderUIDocument/UIDocumentRenderer to re-run $query sources');
      }

      await runDataSources(this.dataSources, { adapter: this.dataAdapter, stateStore: this.stateStore, session: this.session }, [target]);

      const status = this.stateStore.getValue(`$data.${target}.status`);
      if (status === "success") {
        const rows = this.stateStore.getValue(`$data.${target}.rows`);
        respond({ success: true, target });
        if (config.onSuccess) this.executeAction(config.onSuccess, rows);
      } else {
        const error = this.stateStore.getValue(`$data.${target}.error`);
        const message = error && typeof error === "object" && "message" in error
          ? String((error as { message: unknown }).message)
          : `"query" action target "${target}" failed`;
        respond({ success: false, target, error: message });
        if (config.onError) this.executeAction(config.onError, { target, error: message });
      }
    } catch (error) {
      const normalized = normalizeMutationError(error);
      respond({ success: false, target: config.target, ...(normalized.code ? { code: normalized.code } : {}), error: normalized.message });
      if (config.onError) this.executeAction(config.onError, normalized);
    }
  }

  private executeApi(config: { url: string; method: string; body?: Record<string, unknown>; dataSource?: string }): void {
    assertWritablePathFields("api", config, ["dataSource"]);
    void this.fetchApi(config);
  }

  private async fetchApi(config: { url: string; method: string; body?: Record<string, unknown>; dataSource?: string }): Promise<void> {
    if (this.inFlightApiCalls >= this.apiMaxConcurrentCalls) {
      this.eventBus.emit("api-response", {
        success: false,
        error: `Too many concurrent "api" actions in flight (limit: ${this.apiMaxConcurrentCalls})`,
      });
      this.eventBus.emit("snackbar", { message: "Too many API requests in flight", duration: 5000 });
      return;
    }

    this.inFlightApiCalls++;
    try {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(config.url, typeof window !== "undefined" ? window.location.href : undefined);
      } catch {
        throw new Error(`Invalid API URL: ${config.url}`);
      }
      if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
        throw new Error(`Unsupported API URL scheme: ${parsedUrl.protocol}`);
      }

      if (!this.isApiUrlAllowed(parsedUrl)) {
        throw new Error(
          this.apiAllowlist
            ? `API host "${parsedUrl.host}" is not in the configured apiAllowlist`
            : `"api" actions are disabled by default — pass apiAllowlist to renderUIDocument/ActionInterpreter to allow specific hosts (e.g. apiAllowlist: ["api.example.com"])`,
        );
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

      let response: Response;
      try {
        response = await fetch(parsedUrl, {
          method: config.method,
          headers: {
            "Content-Type": "application/json",
          },
          body: config.body ? JSON.stringify(config.body) : undefined,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!response.ok) {
        throw new Error(`API error: ${response.status}`);
      }

      const contentType = response.headers?.get?.("content-type");
      if (contentType && !contentType.includes("json")) {
        throw new Error(`API response Content-Type "${contentType}" is not JSON`);
      }

      const declaredLength = response.headers?.get?.("content-length");
      if (declaredLength && Number(declaredLength) > this.apiMaxResponseBytes) {
        throw new Error(
          `API response too large (${declaredLength} bytes, limit ${this.apiMaxResponseBytes})`,
        );
      }

      const text = await response.text();
      const actualBytes = new TextEncoder().encode(text).length;
      if (actualBytes > this.apiMaxResponseBytes) {
        throw new Error(
          `API response too large (${actualBytes} bytes, limit ${this.apiMaxResponseBytes})`,
        );
      }

      const data = JSON.parse(text);

      if (config.dataSource && this.stateStore) {
        this.stateStore.setState(config.dataSource, data);
      }

      this.eventBus.emit("api-response", { success: true, data });
    } catch (error) {
      this.eventBus.emit("api-response", {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      });
      this.eventBus.emit("snackbar", {
        message: error instanceof Error ? error.message : "API request failed",
        duration: 5000,
      });
    } finally {
      this.inFlightApiCalls--;
    }
  }

  private isApiUrlAllowed(url: URL): boolean {
    if (!this.apiAllowlist) return false;
    if (typeof this.apiAllowlist === "function") return this.apiAllowlist(url);
    return isHostAllowed(url.host, this.apiAllowlist);
  }

  private buildScope(): RenderScope {
    const stateSnapshot = this.stateStore?.getValue() as Record<string, unknown> | undefined;
    return {
      state: stateSnapshot,
      session: this.session,
      route: this.route,
      data: this.data,
    };
  }
}
