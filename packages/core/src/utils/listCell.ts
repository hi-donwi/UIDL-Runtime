/*
 * ListCell's cell semantics, as pure functions.
 *
 * Meridian renders a list cell through its column format rule and right-aligns it when
 * `isNumeric(column.fieldtype)` (ListCell + src/utils.ts).
 * Status columns are the exception: they go through a `render` that returns a StatusPill
 * (StatusPill, `statusColorMap`).
 *
 * The static Meridian reference reproduced that in `templates/src/meridian/meridianLayout.ts` by baking
 * formatted strings into the document at build time. A list driven by a live `$query` has no
 * build step to bake into, so the same rules have to live in the widget — which is what this
 * file gives it. Keeping them here (not in the widget file) keeps them testable without React
 * and lets the static path import the very same status map instead of keeping a second copy.
 */

/** StatusPill — `statusColorMap`. */
const STATUS_COLORS: Record<string, string> = {
  draft: "gray",
  cancelled: "red",
  outstanding: "orange",
  "not transferred": "orange",
  "not saved": "orange",
  "not submitted": "orange",
  paid: "green",
  lunas: "green",
  saved: "blue",
  submitted: "blue",
  return: "gray",
  "return issued": "gray",
  unpaid: "red",
  "belum bayar": "red",
  overdue: "red",
  "partly paid": "yellow",
  "partially paid": "yellow",
  pending: "yellow",
  expired: "red",
  active: "green",
  maxed: "orange",
  // Order/quotation lifecycle labels the Meridian map has no entry for, coloured on the same
  // logic it uses elsewhere: open work is blue, a completed outcome green, a dead one red.
  open: "blue",
  won: "green",
  lost: "red",
  fulfilled: "green",
  closed: "gray",
  archived: "gray",
};

/**
 * The pill colour for a status label. A column may name the colour of its own labels
 * (`DataTableColumn.statusColors`): a document in another language, or with its own lifecycle,
 * uses labels the built-in map cannot know. Column entries win, compared trimmed and
 * case-insensitively like the built-in map, which stays the fallback; anything still unmapped
 * is gray.
 */
export function statusColor(status: string, columnColors?: Readonly<Record<string, string>>): string {
  const key = status.trim().toLowerCase();
  if (columnColors) {
    for (const [label, color] of Object.entries(columnColors)) {
      if (typeof color === "string" && label.trim().toLowerCase() === key) return color;
    }
  }
  return STATUS_COLORS[key] ?? "gray";
}

/**
 * How a column's values are printed. Mirrors the `fieldtype` distinctions Meridian's formatter
 * actually branches on, not the full widget list — `text` is everything with no special rule.
 */
/**
 * `number` is a plain decimal without digit grouping (a rate). `decimal` groups the integer digits
 * in the column's locale and keeps the fraction exactly as the value has it, also for an integer.
 */
export type CellFormat = "text" | "currency" | "number" | "decimal" | "integer" | "date" | "status" | "check";

/** `isNumeric` in utils.ts — the fieldtypes Meridian right-aligns. */
export function isNumericFormat(format: CellFormat | undefined): boolean {
  return format === "currency" || format === "number" || format === "decimal" || format === "integer";
}

export interface CellFormatOptions {
  /** BCP 47 tag for number/date formatting. Meridian uses the instance's locale. */
  locale?: string;
  /** ISO 4217 code. When set, `currency` columns print with the symbol. */
  currency?: string;
  /** Decimal places for `number` columns — SystemSettings.displayPrecision upstream. */
  precision?: number;
  /** Text for `check` cells. Defaults to "True" / "False". */
  booleanLabels?: { true: string; false: string };
}

/**
 * fyo/utils/format.ts branches per fieldtype, and only Currency gets a symbol:
 *
 *   Float     `Number(value).toFixed(displayPrecision)` — a plain decimal, no grouping
 *   Int       `Math.trunc(Number(value)).toString()`    — no grouping either
 *   Currency  `formatCurrency(...)`                     — symbol + locale grouping
 *
 * The distinction matters beyond cosmetics: a "Rate %" column is a Float, and formatting it
 * as Currency printed `IDR 2` for a 2% withholding rate.
 */
function formatDecimalString(value: string, format: "integer" | "number", options: CellFormatOptions): string {
  const text = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return text;
  const sign = text.startsWith("-") ? "-" : "";
  const unsigned = text.replace(/^[-+]/, "");
  const [rawWhole = "", fraction = ""] = unsigned.split(".", 2);
  const whole = (rawWhole || "0").replace(/^0+(?=\d)/, "");
  if (format === "integer") return `${sign}${whole}`;
  const precision = options.precision ?? DEFAULT_DISPLAY_PRECISION;
  if (precision <= 0) return `${sign}${whole}`;
  const padded = fraction.length < precision ? fraction.padEnd(precision, "0") : fraction;
  return `${sign}${whole}.${padded}`;
}

function formatNumeric(value: number, format: CellFormat, options: CellFormatOptions): string {
  if (format === "currency") {
    const locale = options.locale ?? "en-US";
    const currency = options.currency;
    // Meridian prints money with the company currency and its own precision. Zero-decimal
    // currencies (IDR, JPY) would otherwise render a misleading ",00" tail, so the fraction
    // digits are left to Intl's per-currency default rather than pinned here.
    const formatter = currency
      ? cachedFormatter(numberFormats, `${locale}|${currency}`, () => new Intl.NumberFormat(locale, { style: "currency", currency }))
      : cachedFormatter(numberFormats, `${locale}|`, () => new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    return formatter.format(value);
  }
  if (format === "integer") return String(Math.trunc(value));
  return value.toFixed(options.precision ?? DEFAULT_DISPLAY_PRECISION);
}

/**
 * A decimal with its integer digits grouped as the locale groups them. The fraction keeps every
 * digit the value carries: a database decimal is never rounded or padded here, and never passes
 * through a double. A value that is not a plain decimal stays as written.
 */
function formatGroupedDecimal(value: string, options: CellFormatOptions): string {
  const parts = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(value.trim());
  if (!parts || !(parts[2] || parts[3])) return value;
  const [, sign = "", whole = "", fraction = ""] = parts;
  const locale = options.locale ?? "en-US";
  const formatter = cachedFormatter(numberFormats, `${locale}|grouped`, () => new Intl.NumberFormat(locale));
  const grouped = formatter.format(BigInt(whole || "0"));
  const minus = sign === "-" ? "-" : "";
  if (!fraction) return `${minus}${grouped}`;
  // 1.1 in the same formatter gives the locale's separator; each digit its numerals.
  const separator = formatter.formatToParts(1.1).find((part) => part.type === "decimal")?.value ?? ".";
  return `${minus}${grouped}${separator}${[...fraction].map((digit) => formatter.format(Number(digit))).join("")}`;
}

/** SystemSettings.displayPrecision — Meridian ships 2. */
const DEFAULT_DISPLAY_PRECISION = 2;

/**
 * The `Intl` formatters built so far, by locale and options. Building one costs far more than
 * formatting with it, and a table formats every cell of a column with the same one. A document
 * names the locales and currencies, so the cache is bounded: past the bound the oldest goes.
 * A formatter keeps the time zone it was built in, as one built for the whole page would.
 */
const MAX_CACHED_FORMATTERS = 32;
const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** The formatter under `key`, built and kept on first use. A build that throws keeps nothing. */
function cachedFormatter<F>(cache: Map<string, F>, key: string, build: () => F): F {
  const known = cache.get(key);
  if (known !== undefined) return known;
  const formatter = build();
  if (cache.size >= MAX_CACHED_FORMATTERS) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(key, formatter);
  return formatter;
}

/**
 * Returns the printable text for a cell, or `null` when the caller should render a status pill
 * instead (the one case Meridian does not render as text).
 */
export function formatCellValue(
  value: unknown,
  format: CellFormat | undefined,
  options: CellFormatOptions = {},
): string {
  if (value === undefined || value === null) return "";

  // fyo/utils/format.ts: `titleCase(Boolean(value).toString())`.
  if (format === "check") return value ? options.booleanLabels?.true ?? "True" : options.booleanLabels?.false ?? "False";

  if (format === "date") {
    // A value that is not a real date must survive as itself — a half-typed filter value or a
    // free-text column mistagged as a date should not silently print "Invalid Date".
    const date = value instanceof Date ? value : new Date(String(value));
    if (Number.isNaN(date.getTime())) return String(value);
    const locale = options.locale ?? "en-US";
    return cachedFormatter(dateFormats, locale, () => new Intl.DateTimeFormat(locale, { dateStyle: "medium" })).format(date);
  }

  if (isNumericFormat(format)) {
    if (format === "decimal") return formatGroupedDecimal(String(value), options);
    if (typeof value === "string" && (format === "integer" || format === "number")) return formatDecimalString(value, format, options);
    const numeric = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(numeric)) return String(value);
    return formatNumeric(numeric, format as CellFormat, options);
  }

  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}
