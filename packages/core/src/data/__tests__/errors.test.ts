import { describe, expect, it } from "vitest";
import { DataError, hasDataErrorCode, isDataError, type DataErrorCode } from "../errors";

/** An error with a `code`, as a package that does not import the runtime throws it. */
function errorWithCode(code: unknown): Error {
  return Object.assign(new Error("Not allowed"), { name: "DataError", code });
}

describe("hasDataErrorCode", () => {
  it.each<DataErrorCode>([
    "not_found",
    "validation",
    "conflict",
    "unauthorized",
    "forbidden",
    "rate_limited",
    "network",
    "timeout",
    "server",
  ])("recognises an error of any class with the code %s", (code) => {
    expect(hasDataErrorCode(errorWithCode(code))).toBe(true);
    expect(hasDataErrorCode(new DataError("Not allowed", code))).toBe(true);
  });

  it.each<[string, unknown]>([
    ["a code of Node", errorWithCode("ECONNREFUSED")],
    ["a code that names a property of every object", errorWithCode("constructor")],
    ["a numeric code, as a DOMException has", new DOMException("Aborted", "AbortError")],
    ["no code", new TypeError("boom")],
    ["a known code on a value that is no Error", { code: "forbidden", message: "Not allowed" }],
    ["nothing at all", undefined],
  ])("does not recognise %s", (_case, value) => {
    expect(hasDataErrorCode(value)).toBe(false);
  });

  it("recognises the runtime's own DataError whatever its code, which a host may have added", () => {
    expect(hasDataErrorCode(new DataError("Over quota", "quota" as DataErrorCode))).toBe(true);
  });
});

describe("isDataError", () => {
  it("tells the runtime's own class, not the shape: only that class vouches for fields", () => {
    expect(isDataError(new DataError("Not allowed", "forbidden"))).toBe(true);
    expect(isDataError(errorWithCode("forbidden"))).toBe(false);
  });
});
