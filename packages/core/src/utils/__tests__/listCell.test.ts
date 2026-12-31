import { afterEach, describe, expect, it } from "vitest";
import { formatCellValue, isNumericFormat, statusColor } from "../listCell";

describe("formatCellValue — ListCell's `the column format rule` rules", () => {
  it("prints currency with the declared symbol instead of the raw integer", () => {
    // The defect this exists for: a Sales Order list showed `1500000`.
    expect(formatCellValue(1500000, "currency", { locale: "id-ID", currency: "IDR" }))
      .toMatch(/^Rp\s?1\.500\.000/);
  });

  it("falls back to a grouped number when the host declares no currency", () => {
    expect(formatCellValue(1500000, "currency", { locale: "en-US" })).toBe("1,500,000.00");
  });

  it("formats dates rather than echoing the ISO string", () => {
    expect(formatCellValue("2026-08-31", "date", { locale: "en-US" })).toBe("Aug 31, 2026");
  });

  it("leaves an unparseable date as its own text rather than printing Invalid Date", () => {
    expect(formatCellValue("not a date", "date")).toBe("not a date");
  });

  it("leaves a non-numeric value in a numeric column as itself", () => {
    expect(formatCellValue("n/a", "currency", { currency: "IDR" })).toBe("n/a");
  });

  it("renders nullish cells as empty, never as 'null'", () => {
    expect(formatCellValue(null, "currency", { currency: "IDR" })).toBe("");
    expect(formatCellValue(undefined, "text")).toBe("");
  });

  it("passes text through unchanged", () => {
    expect(formatCellValue("Sales Order 001", "text")).toBe("Sales Order 001");
    expect(formatCellValue("Sales Order 001", undefined)).toBe("Sales Order 001");
  });

  it("prints a check column the way the column format rule does", () => {
    // `titleCase(Boolean(value).toString())` upstream — not a tick, and never blank, which
    // left an Enabled column looking like it had no value at all.
    expect(formatCellValue(true, "check")).toBe("True");
    expect(formatCellValue(false, "check")).toBe("False");
    const booleanLabels = { true: "Ya", false: "Tidak" };
    expect(formatCellValue(true, "check", { booleanLabels })).toBe("Ya");
    expect(formatCellValue(false, "check", { booleanLabels })).toBe("Tidak");
  });

  it("prints a Float as a fixed decimal, never as money", () => {
    // The defect: a "Rate %" column mapped to the Currency widget rendered `IDR 2` for 2%.
    expect(formatCellValue(2, "number", { currency: "IDR", locale: "id-ID" })).toBe("2.00");
    expect(formatCellValue(2.5, "number")).toBe("2.50");
  });

  it("preserves decimal strings beyond the safe integer range", () => {
    expect(formatCellValue("1234567890123.45", "number", { precision: 2 })).toBe("1234567890123.45");
    expect(formatCellValue("1234567890123", "number", { precision: 2 })).toBe("1234567890123.00");
  });

  it("prints an Int truncated and ungrouped, like Math.trunc().toString()", () => {
    expect(formatCellValue(1500000, "integer", { locale: "id-ID" })).toBe("1500000");
    expect(formatCellValue(3.9, "integer")).toBe("3");
  });
});

describe("formatCellValue · the formatters of a table", () => {
  // A table formats every cell of a column with the same locale and currency. Building an
  // `Intl` formatter costs far more than using one, so a column builds at most one. The bound
  // is "at most": another test of this file may have built it already.
  const CELLS = 500;
  const restores: Array<() => void> = [];

  /**
   * Counts the formatters `Intl[name]` builds until the test ends. They are built by the real
   * constructor, so they work as before and may be kept. (`vi.spyOn` builds them with the
   * prototype of the spy, which has no `format`.)
   */
  function countBuilds(name: "NumberFormat" | "DateTimeFormat"): { count: number } {
    const counter = { count: 0 };
    const original = Intl[name];
    const counting = new Proxy(original, {
      construct(target, args) {
        counter.count += 1;
        return Reflect.construct(target, args);
      },
    });
    Object.defineProperty(Intl, name, { value: counting, writable: true, configurable: true });
    restores.push(() => Object.defineProperty(Intl, name, { value: original, writable: true, configurable: true }));
    return counter;
  }

  afterEach(() => {
    for (const restore of restores.splice(0)) restore();
  });

  it("builds at most one currency formatter for a column of one locale and currency", () => {
    const built = countBuilds("NumberFormat");
    for (let row = 0; row < CELLS; row += 1) {
      formatCellValue(row * 1000, "currency", { locale: "de-DE", currency: "EUR" });
    }
    expect(built.count).toBeLessThanOrEqual(1);
  });

  it("builds at most one number formatter for a money column without a currency", () => {
    const built = countBuilds("NumberFormat");
    for (let row = 0; row < CELLS; row += 1) formatCellValue(row * 1000, "currency", { locale: "fr-FR" });
    expect(built.count).toBeLessThanOrEqual(1);
  });

  it("builds at most one date formatter for a date column of one locale", () => {
    const built = countBuilds("DateTimeFormat");
    for (let row = 0; row < CELLS; row += 1) {
      formatCellValue(`2026-01-${String((row % 28) + 1).padStart(2, "0")}`, "date", { locale: "de-DE" });
    }
    expect(built.count).toBeLessThanOrEqual(1);
  });

  it("prints each locale and currency with its own formatter", () => {
    expect(formatCellValue(1234.5, "currency", { locale: "de-DE", currency: "EUR" })).toBe(
      new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(1234.5),
    );
    expect(formatCellValue(1234.5, "currency", { locale: "de-DE", currency: "USD" })).toBe(
      new Intl.NumberFormat("de-DE", { style: "currency", currency: "USD" }).format(1234.5),
    );
    expect(formatCellValue(1234.5, "currency", { locale: "en-US", currency: "EUR" })).toBe(
      new Intl.NumberFormat("en-US", { style: "currency", currency: "EUR" }).format(1234.5),
    );
    expect(formatCellValue(1234.5, "currency", { locale: "de-DE" })).toBe("1.234,50");
    expect(formatCellValue("2026-08-31", "date", { locale: "de-DE" })).toBe(
      new Intl.DateTimeFormat("de-DE", { dateStyle: "medium" }).format(new Date("2026-08-31")),
    );
  });

  it("still refuses a currency code Intl does not accept, every time", () => {
    expect(() => formatCellValue(1, "currency", { currency: "EURO" })).toThrow(RangeError);
    expect(() => formatCellValue(1, "currency", { currency: "EURO" })).toThrow(RangeError);
  });
});

describe("isNumericFormat — Meridian's right-align rule", () => {
  it("covers exactly the numeric fieldtypes", () => {
    expect(isNumericFormat("currency")).toBe(true);
    expect(isNumericFormat("number")).toBe(true);
    expect(isNumericFormat("integer")).toBe(true);
    expect(isNumericFormat("date")).toBe(false);
    expect(isNumericFormat("status")).toBe(false);
    expect(isNumericFormat(undefined)).toBe(false);
  });
});

describe("statusColor — StatusPill's statusColorMap", () => {
  it("maps known statuses case- and space-insensitively", () => {
    expect(statusColor("Paid")).toBe("green");
    expect(statusColor(" SUBMITTED ")).toBe("blue");
    expect(statusColor("Cancelled")).toBe("red");
  });

  it("falls back to gray for anything unmapped", () => {
    expect(statusColor("Whatever")).toBe("gray");
  });

  it("colours a column's own labels from its colour map, case- and space-insensitively", () => {
    const columnColors = { Disetujui: "green", " menunggu ": "yellow" };
    expect(statusColor("disetujui", columnColors)).toBe("green");
    expect(statusColor(" MENUNGGU", columnColors)).toBe("yellow");
  });

  it("lets the column map win over the built-in map, which stays the fallback", () => {
    const columnColors = { paid: "orange" };
    expect(statusColor("Paid", columnColors)).toBe("orange");
    expect(statusColor("Cancelled", columnColors)).toBe("red");
    expect(statusColor("Ditolak", columnColors)).toBe("gray");
  });

  it("ignores column map entries whose colour is not text", () => {
    const columnColors = { Paid: 3 } as unknown as Record<string, string>;
    expect(statusColor("Paid", columnColors)).toBe("green");
  });
});

describe("formatCellValue — decimal strings", () => {
  const id = (value: unknown) => formatCellValue(value, "decimal", { locale: "id-ID" });

  it("groups the whole part and keeps every fraction digit", () => {
    expect(id("2750000.5")).toBe("2.750.000,5");
    expect(id("350000.00")).toBe("350.000,00");
    expect(id("-1234567")).toBe("-1.234.567");
    expect(id("12345678901234567890.000001")).toBe("12.345.678.901.234.567.890,000001");
    expect(formatCellValue("2750000.5", "decimal", { locale: "en-US" })).toBe("2,750,000.5");
  });

  it("leaves what is not a plain decimal as it is", () => {
    expect(id("n/a")).toBe("n/a");
    expect(id("1e9")).toBe("1e9");
    expect(isNumericFormat("decimal")).toBe(true);
  });
});
