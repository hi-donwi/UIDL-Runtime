import { describe, expect, it } from "vitest";
import { createHttpAdapter } from "../adapters/http";
import { createInMemoryAdapter } from "../adapters/inMemory";
import { DataError, type DataErrorCode } from "../errors";
import { startMockHttpServer } from "../testing/mockHttpServer";

function adapterAnswering(status: number, body?: unknown) {
  return createHttpAdapter({
    baseUrl: "http://api.local",
    fetchImpl: async () => new Response(body === undefined ? null : JSON.stringify(body), { status }),
  });
}

describe("HttpAdapter · the code of a failed response", () => {
  it.each<[number, DataErrorCode]>([
    [400, "validation"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [408, "timeout"],
    [409, "conflict"],
    [412, "conflict"],
    [418, "validation"],
    [422, "validation"],
    [429, "rate_limited"],
    [500, "server"],
    [503, "server"],
  ])("answers %i with %s", async (status, code) => {
    await expect(adapterAnswering(status).query({ collection: "invoices" })).rejects.toMatchObject({
      name: "DataError",
      code,
      message: `HTTP ${status}`,
    });
  });

  it("goes by the status and not by a code in the body, and keeps the message and the fields", async () => {
    const adapter = adapterAnswering(401, { error: { code: "validation", message: "The token has expired", fields: { token: "Expired" } } });

    await expect(adapter.query({ collection: "invoices" })).rejects.toMatchObject({
      code: "unauthorized",
      message: "The token has expired",
      fields: { token: "Expired" },
    });
  });

  it.each<DataErrorCode>(["unauthorized", "rate_limited"])("carries %s through the mock server", async (code) => {
    const backend = createInMemoryAdapter();
    backend.query = async () => {
      throw new DataError("refused", code);
    };
    const server = await startMockHttpServer({ adapter: backend });
    try {
      const adapter = createHttpAdapter({ baseUrl: `${server.url}/api` });
      await expect(adapter.query({ collection: "invoices" })).rejects.toMatchObject({ code, message: "refused" });
    } finally {
      await server.close();
    }
  });
});
