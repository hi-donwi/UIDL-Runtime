/** Sanitizers and escaping shared by SEO outputs (zero runtime dependencies). */
import { containsUnsafeMarkupOrScript, isSafeCanonicalUrl } from "./siteManifestConstants";

export const SITE_OG_TYPES = ["website", "article"] as const;
export type SiteOgType = (typeof SITE_OG_TYPES)[number];

const SAFE_ROBOTS_PATTERN = /^[a-z0-9,:=\- ]+$/i;

const MARKUP_ENTITIES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escapes a string for HTML or XML text and quoted attribute values. */
export function escapeMarkup(value: string): string {
  return value.replace(/[&<>"']/g, (char) => MARKUP_ENTITIES[char]!);
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function sanitizeText(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || hasControlChar(trimmed) || containsUnsafeMarkupOrScript(trimmed)) return undefined;
  return trimmed;
}

export function sanitizeRobots(value: string | undefined, fallback: string): string {
  const cleaned = sanitizeText(value);
  return cleaned && SAFE_ROBOTS_PATTERN.test(cleaned) ? cleaned : fallback;
}

/** Returns the `https://host[:port]` form of a safe http(s) origin. */
export function parseOrigin(origin: string | undefined): string | undefined {
  if (typeof origin !== "string") return undefined;
  const clean = origin.trim();
  if (!clean || clean.startsWith("/") || hasControlChar(clean) || !isSafeCanonicalUrl(clean)) return undefined;
  return new URL(clean).origin;
}

/** Sanitizes a canonical or image URL, making relative paths absolute when an origin is known. */
export function resolvePublicUrl(raw: string | undefined, origin: string | undefined): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || hasControlChar(trimmed) || !isSafeCanonicalUrl(trimmed)) return undefined;
  if (!trimmed.startsWith("/")) return trimmed;
  // A route pattern such as `/products/:slug` is not an address.
  if (/\/:|\*/.test(trimmed)) return undefined;
  const base = parseOrigin(origin);
  return base ? `${base}${trimmed}` : trimmed;
}
