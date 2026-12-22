import { describe, expect, it, vi } from "vitest";
import { createHttpAdapter, type HttpAdapterOptions } from "../adapters/http";
import type { DataAdapter } from "../types";

interface Sent {
  signal: AbortSignal;
  answer(): void;
}

/** A `fetch` that answers when the test says so, and rejects as the real one does when its signal aborts. */
function adapterWaiting(options: Partial<HttpAdapterOptions> = {}) {
  const sent: Sent[] = [];
  const fetchImpl = vi.fn(
    (_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        const signal = init?.signal as AbortSignal;
        signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
        sent.push({
          signal,
          answer: () => resolve(new Response(JSON.stringify({ rows: [{ id: "A" }], total: 1, page: 1, pageSize: 20 }), { status: 200 })),
        });
      }),
  );
  return { adapter: createHttpAdapter({ baseUrl: "http://api.local", fetchImpl, ...options }), sent, fetchImpl };
}

const query = { collection: "invoices" };

describe("HttpAdapter · aborting a call", () => {
  it.each<[string, (adapter: DataAdapter, signal: AbortSignal) => Promise<unknown>]>([
    ["query", (adapter, signal) => adapter.query(query, signal)],
    ["get", (adapter, signal) => adapter.get("invoices", "1", signal)],
    ["create", (adapter, signal) => adapter.create({ collection: "invoices", data: {} }, signal)],
    ["update", (adapter, signal) => adapter.update({ collection: "invoices", id: "1", data: {} }, signal)],
    ["remove", (adapter, signal) => adapter.remove("invoices", "1", signal)],
    ["transition", (adapter, signal) => adapter.transition({ collection: "invoices", id: "1", transition: "submit" }, signal)],
    ["report", (adapter, signal) => adapter.report("ageing", {}, signal)],
  ])("cancels the network request of %s", async (_name, call) => {
    const { adapter, sent } = adapterWaiting();
    const caller = new AbortController();

    const answer = call(adapter, caller.signal);
    expect(sent[0].signal.aborted).toBe(false);
    caller.abort();

    await expect(answer).rejects.toMatchObject({ name: "DataError", code: "network", message: "HTTP request was aborted" });
    expect(sent[0].signal.aborted).toBe(true);
  });

  it("sends nothing for a caller that has already aborted", async () => {
    const { adapter, fetchImpl } = adapterWaiting();

    await expect(adapter.create({ collection: "invoices", data: {} }, AbortSignal.abort())).rejects.toMatchObject({ code: "network" });

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("keeps a shared request while one of its callers waits, and cancels it when the last one aborts", async () => {
    const { adapter, sent, fetchImpl } = adapterWaiting();
    const first = new AbortController();
    const second = new AbortController();
    const answers = [adapter.query(query, first.signal), adapter.query(query, second.signal)];
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    first.abort();
    await expect(answers[0]).rejects.toMatchObject({ code: "network" });
    expect(sent[0].signal.aborted).toBe(false);

    second.abort();
    await expect(answers[1]).rejects.toMatchObject({ code: "network" });
    expect(sent[0].signal.aborted).toBe(true);
  });

  it("does not cancel a shared request that a caller without a signal waits for", async () => {
    const { adapter, sent } = adapterWaiting();
    const caller = new AbortController();
    const aborted = adapter.query(query, caller.signal);
    const kept = adapter.query(query);

    caller.abort();
    await expect(aborted).rejects.toMatchObject({ code: "network" });
    expect(sent[0].signal.aborted).toBe(false);
    sent[0].answer();

    await expect(kept).resolves.toMatchObject({ rows: [{ id: "A" }] });
  });

  it("sends a new request for a read that follows a cancelled one at once", async () => {
    const { adapter, sent } = adapterWaiting();
    const caller = new AbortController();
    const cancelled = adapter.query(query, caller.signal);
    caller.abort();

    const next = adapter.query(query);
    expect(sent).toHaveLength(2);
    sent[1].answer();

    await expect(cancelled).rejects.toMatchObject({ code: "network" });
    await expect(next).resolves.toMatchObject({ total: 1 });
  });

  it("does not send the request of a caller that aborts while the headers are awaited", async () => {
    let refresh: (headers: HeadersInit) => void = () => undefined;
    const { adapter, fetchImpl } = adapterWaiting({ headers: () => new Promise<HeadersInit>((resolve) => (refresh = resolve)) });
    const caller = new AbortController();
    const answer = adapter.query(query, caller.signal);

    caller.abort();
    refresh({ Authorization: "Bearer late" });

    await expect(answer).rejects.toMatchObject({ code: "network" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("still reports a request that takes too long as a timeout", async () => {
    const { adapter, sent } = adapterWaiting({ timeoutMs: 10 });

    await expect(adapter.query(query, new AbortController().signal)).rejects.toMatchObject({ code: "timeout", message: "HTTP request timed out" });

    expect(sent[0].signal.aborted).toBe(true);
  });

  it("leaves no listener on the signal of its caller once the request has ended", async () => {
    const { adapter, sent } = adapterWaiting();
    const caller = new AbortController();
    const added = vi.spyOn(caller.signal, "addEventListener");
    const removed = vi.spyOn(caller.signal, "removeEventListener");

    const answer = adapter.query(query, caller.signal);
    sent[0].answer();
    await answer;

    expect(added).toHaveBeenCalled();
    expect(removed).toHaveBeenCalledTimes(added.mock.calls.length);
  });
});
