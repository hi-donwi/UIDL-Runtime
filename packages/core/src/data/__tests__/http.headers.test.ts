import { describe, expect, it, vi } from "vitest";
import { createHttpAdapter, type HttpAdapterOptions } from "../adapters/http";
import { DataError } from "../errors";

/** An adapter with these headers, and what each request it sent carried on the wire. */
function adapterWith(headers: HttpAdapterOptions["headers"], options: Partial<HttpAdapterOptions> = {}) {
  const sent: Headers[] = [];
  const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    sent.push(new Headers(init?.headers));
    return new Response(JSON.stringify({ rows: [], total: 0, page: 1, pageSize: 20 }), { status: 200 });
  });
  return { adapter: createHttpAdapter({ baseUrl: "http://api.local", fetchImpl, headers, ...options }), sent, fetchImpl };
}

describe("HttpAdapter · headers of the host", () => {
  it.each<[string, HeadersInit]>([
    ["a plain object", { Authorization: "Bearer one", "X-Tenant": "acme" }],
    ["a Headers object", new Headers({ Authorization: "Bearer one", "X-Tenant": "acme" })],
    [
      "a list of pairs",
      [
        ["Authorization", "Bearer one"],
        ["X-Tenant", "acme"],
      ],
    ],
  ])("sends them when they are %s", async (_shape, headers) => {
    const { adapter, sent } = adapterWith(headers);

    await adapter.query({ collection: "invoices" });

    expect(sent[0].get("authorization")).toBe("Bearer one");
    expect(sent[0].get("x-tenant")).toBe("acme");
    expect(sent[0].get("accept")).toBe("application/json");
    expect(sent[0].get("content-type")).toBe("application/json");
  });

  it("replaces a header of its own with the one of the host, however its name is written", async () => {
    const { adapter, sent } = adapterWith({ accept: "application/vnd.acme+json" });

    await adapter.query({ collection: "invoices" });

    expect(sent[0].get("accept")).toBe("application/vnd.acme+json");
  });

  it.each<[string, HeadersInit]>([
    ["a plain object", { Authorization: "Bearer stale", "X-Tenant": "acme" }],
    ["a Headers object", new Headers({ "X-Tenant": "acme" })],
  ])("lets a fetchImpl spread them into its own when they are %s", async (_shape, headers) => {
    const sent: Headers[] = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      sent.push(new Headers({ ...(init?.headers as Record<string, string>), Authorization: "Bearer fresh" }));
      return new Response(JSON.stringify({ rows: [], total: 0 }), { status: 200 });
    };

    await createHttpAdapter({ baseUrl: "http://api.local", fetchImpl, headers }).query({ collection: "invoices" });

    expect(Object.fromEntries(sent[0])).toEqual({
      accept: "application/json",
      authorization: "Bearer fresh",
      "content-type": "application/json",
      "x-tenant": "acme",
    });
  });

  it.each<[string, (token: () => string) => HttpAdapterOptions["headers"]]>([
    ["a function", (token) => () => ({ Authorization: token() })],
    ["an async function", (token) => async () => new Headers({ Authorization: token() })],
  ])("asks %s for them before each request, so a token can be refreshed", async (_kind, headersOf) => {
    let issued = 0;
    const { adapter, sent } = adapterWith(headersOf(() => `Bearer ${++issued}`));

    await adapter.query({ collection: "invoices" });
    await adapter.create({ collection: "invoices", data: {} });

    expect(sent.map((headers) => headers.get("authorization"))).toEqual(["Bearer 1", "Bearer 2"]);
  });

  it("asks once for the reads that share one request", async () => {
    const headers = vi.fn(async () => ({ Authorization: "Bearer one" }));
    const { adapter, fetchImpl } = adapterWith(headers);

    await Promise.all([adapter.query({ collection: "invoices" }), adapter.query({ collection: "invoices" })]);

    expect(headers).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when the function fails, and rejects with a DataError", async () => {
    const { adapter, fetchImpl } = adapterWith(async () => {
      throw new Error("the token could not be refreshed");
    });

    const error = await adapter.query({ collection: "invoices" }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(DataError);
    expect(error).toMatchObject({ code: "network", message: "the token could not be refreshed" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("passes on the DataError the function throws, so a host can say the session is over", async () => {
    const { adapter } = adapterWith(() => {
      throw new DataError("Sign in again", "unauthorized");
    });

    await expect(adapter.query({ collection: "invoices" })).rejects.toMatchObject({ code: "unauthorized", message: "Sign in again" });
  });

  it("counts the wait for the function in the timeout, and does not send the request afterwards", async () => {
    let refresh: (headers: HeadersInit) => void = () => undefined;
    const { adapter, fetchImpl } = adapterWith(() => new Promise<HeadersInit>((resolve) => (refresh = resolve)), { timeoutMs: 10 });

    await expect(adapter.query({ collection: "invoices" })).rejects.toMatchObject({ code: "timeout" });
    refresh({ Authorization: "Bearer late" });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
