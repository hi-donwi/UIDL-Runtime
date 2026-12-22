import type { DataAdapter } from "../data/types";
import { hasDataErrorCode } from "../data/errors";
import type { DocumentStateStore } from "./createDocumentState";
import { queryDataSourceEntries, resolveQueryDescriptor } from "./dataSources";
import type { DataSourceStatus, QueryDataSource } from "./dataSources";

/** What an adapter with a realtime feed has: `DataAdapter.subscribe` is optional. */
export type SubscribingAdapter = DataAdapter & Required<Pick<DataAdapter, "subscribe">>;

export function canSubscribe(adapter: DataAdapter | undefined): adapter is SubscribingAdapter {
  return typeof adapter?.subscribe === "function";
}

/** The subscriptions of one document to one adapter, one for each `$query` source. */
export interface DataSourceSubscriptions {
  /**
   * Brings the subscriptions in line with the sources as they resolve now: subscribes to a source
   * that is new or whose resolved query changed, and ends the subscription of one that changed or
   * is gone. The others are left alone, so it may be called after every write of the store.
   */
  update(dataSources: Record<string, unknown> | undefined, session: Record<string, unknown> | undefined): void;
  /** Ends every subscription. What an adapter still delivers afterwards is dropped. */
  close(): void;
}

interface Subscription {
  /** The resolved query it was made with, serialized. */
  readonly query: string;
  end(): void;
}

/**
 * Keeps `$data.<name>` in step with `adapter.subscribe`. A message is one write of the store, so
 * that nothing reads the rows of one message with the total of another. An error the adapter
 * reports or throws is written as a failed fetch is, `status: "error"` and `error: {code, message}`,
 * and the rows stay. A source the adapter refused is asked for again when its query changes.
 */
export function openDataSourceSubscriptions(adapter: SubscribingAdapter, stateStore: DocumentStateStore): DataSourceSubscriptions {
  const open = new Map<string, Subscription>();

  const subscribe = (name: string, descriptor: QueryDataSource, session: Record<string, unknown> | undefined) => {
    const resolved = resolveQueryDescriptor(descriptor, { state: stateStore.getValue() as Record<string, unknown>, session });
    const query = JSON.stringify(resolved);
    const replaced = open.get(name);
    if (replaced?.query === query) return;

    let ended = false;
    let unsubscribe: (() => void) | undefined;
    const end = () => {
      if (ended) return;
      ended = true;
      unsubscribe?.();
    };
    const write = (envelope: Record<string, unknown> & { status: DataSourceStatus }) => {
      if (ended) return;
      const path = `$data.${name}`;
      stateStore.setState(path, { ...(stateStore.getValue(path) as Record<string, unknown> | undefined), ...envelope });
    };
    const fail = (error: unknown) => write({ status: "error", error: errorEnvelope(error) });

    // Held before the adapter is called: it may deliver at once, and that write updates again.
    open.set(name, { query, end });
    replaced?.end();
    if (ended) return;
    try {
      const returned: unknown = adapter.subscribe(resolved, (message) => write({ status: "success", ...messageEnvelope(message), error: null }), fail);
      if (typeof returned === "function") unsubscribe = returned as () => void;
    } catch (error) {
      fail(error);
    }
    // Ended by its own first message, before there was anything to unsubscribe with.
    if (ended) unsubscribe?.();
  };

  return {
    update(dataSources, session) {
      const entries = queryDataSourceEntries(dataSources);
      const names = new Set(entries.map(([name]) => name));
      for (const [name, subscription] of [...open]) {
        if (names.has(name)) continue;
        open.delete(name);
        subscription.end();
      }
      for (const [name, descriptor] of entries) subscribe(name, descriptor, session);
    },
    close() {
      const subscriptions = [...open.values()];
      open.clear();
      for (const subscription of subscriptions) subscription.end();
    },
  };
}

/** A `QueryResult`, a bare list of rows, or a value of the adapter's own, which goes under `data`. */
function messageEnvelope(message: unknown): Record<string, unknown> {
  if (Array.isArray(message)) return { rows: message, total: message.length };
  if (message && typeof message === "object" && "rows" in message) {
    return { rows: message.rows, total: (message as { total?: unknown }).total };
  }
  return { data: message };
}

function errorEnvelope(error: unknown): { code: string; message: string } {
  if (hasDataErrorCode(error)) return { code: error.code, message: error.message };
  return { code: "server", message: error instanceof Error ? error.message : String(error) };
}
