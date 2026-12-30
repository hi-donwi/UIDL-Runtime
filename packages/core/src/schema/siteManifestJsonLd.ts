/** Safe JSON-LD validation and script-safe serialization (zero runtime dependencies). */
import { CATALOG_DEFAULT_PRIVATE_COLUMNS } from "./privateColumns";
import { containsUnsafeMarkupOrScript } from "./siteManifestConstants";

export const SITE_JSON_LD_TYPES = ["Product", "Article", "Organization", "FAQPage"] as const;
export type SiteJsonLdType = (typeof SITE_JSON_LD_TYPES)[number];

const JSON_LD_CONTEXT = "https://schema.org";
const MAX_DEPTH = 8;
const MAX_LENGTH = 32_768;

export interface JsonLdProblem {
  kind: "invalid" | "private_key" | "unsafe_markup";
  message: string;
}

export interface JsonLdCheckOptions {
  /** Extra keys to forbid on top of the built-in private field names. */
  privateKeys?: readonly string[];
  /** Also reject strings that contain markup, scripts, or dangerous URL schemes. */
  rejectMarkup?: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function assertJsonValue(value: unknown, seen: WeakSet<object>, inArray: boolean): void {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("JSON-LD data cannot contain non-finite numbers");
    return;
  }
  if (typeof value === "undefined") {
    if (inArray) throw new TypeError("JSON-LD arrays cannot contain undefined values");
    return;
  }
  if (typeof value !== "object") throw new TypeError(`JSON-LD data cannot contain ${typeof value} values`);
  if (seen.has(value)) throw new TypeError("JSON-LD data cannot contain circular references");
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item) => assertJsonValue(item, seen, true));
  } else if (isPlainObject(value)) {
    Object.values(value).forEach((entry) => assertJsonValue(entry, seen, false));
  } else {
    throw new TypeError("JSON-LD data must contain only plain objects, arrays, and JSON primitives");
  }
  seen.delete(value);
}

/** Validates a plain JSON-serializable object and escapes script-tag breakout sequences. */
export function serializeSafeJsonLd(data: Record<string, unknown>): string {
  if (!isPlainObject(data)) throw new TypeError("JSON-LD data must be a plain object");
  assertJsonValue(data, new WeakSet<object>(), false);
  const escaped = JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  if (/<\s*\/?\s*script/i.test(escaped)) {
    throw new TypeError("Unsafe script breakout sequence detected in JSON-LD output");
  }
  return escaped;
}

function scanValue(value: unknown, depth: number, forbidden: ReadonlySet<string>, rejectMarkup: boolean): JsonLdProblem | null {
  if (typeof value === "string") {
    return rejectMarkup && containsUnsafeMarkupOrScript(value)
      ? { kind: "unsafe_markup", message: "JSON-LD strings must not contain markup, scripts, or dangerous URL schemes" }
      : null;
  }
  if (typeof value !== "object" || value === null) return null;
  if (depth >= MAX_DEPTH) return { kind: "invalid", message: `JSON-LD is nested deeper than ${MAX_DEPTH} levels` };
  for (const [key, entry] of Object.entries(value)) {
    if (forbidden.has(key.toLowerCase())) return { kind: "private_key", message: `JSON-LD key "${key}" is a private field` };
    const problem = scanValue(entry, depth + 1, forbidden, rejectMarkup);
    if (problem) return problem;
  }
  return null;
}

/** Returns why a JSON-LD block may not be published, or `null` when it may. */
export function findJsonLdProblem(value: unknown, options?: JsonLdCheckOptions): JsonLdProblem | null {
  if (!isPlainObject(value) || value["@context"] !== JSON_LD_CONTEXT) {
    return { kind: "invalid", message: `JSON-LD must be an object with "@context": "${JSON_LD_CONTEXT}"` };
  }
  if (!(SITE_JSON_LD_TYPES as readonly unknown[]).includes(value["@type"])) {
    return { kind: "invalid", message: `JSON-LD "@type" must be one of ${SITE_JSON_LD_TYPES.join(", ")}` };
  }
  const forbidden = new Set([...CATALOG_DEFAULT_PRIVATE_COLUMNS, ...(options?.privateKeys ?? [])].map((key) => key.toLowerCase()));
  const problem = scanValue(value, 0, forbidden, options?.rejectMarkup ?? false);
  if (problem) return problem;
  try {
    if (serializeSafeJsonLd(value).length <= MAX_LENGTH) return null;
    return { kind: "invalid", message: `JSON-LD is larger than ${MAX_LENGTH} characters` };
  } catch (error) {
    return { kind: "invalid", message: error instanceof Error ? error.message : "JSON-LD is not serializable" };
  }
}
