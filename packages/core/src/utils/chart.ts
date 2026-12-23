/*
 * Chart helpers shared by the chart components — shared by the Meridian surfaces.
 *
 * Kept out of components/charts.tsx so that module exports components only (the palettes and
 * the formatter are plain values, and mixing them in breaks React Fast Refresh).
 */

const PREFIXES = ["", "K", "M", "B", "T", "Q", "P"];

/**
 * utils/chart.ts — y-axis labels as "1 K" / "12 M" / "3 B".
 *
 * Without `step`, the value is rounded to a whole number of its unit. With `step`, the distance
 * between two ticks of an axis, the label keeps the decimals that put it within a tenth of a step
 * of the value, so two ticks never share a label: on an axis with a tick every 500, 1500 is
 * "1.5 K", where a whole number of thousands printed "2 K", as for 2000.
 */
export function prefixFormat(value: number, step?: number): string {
  const distance = Math.abs(step ?? Number.NaN);
  if (distance > 0 && Number.isFinite(distance) && Number.isFinite(value)) {
    return tickLabel(value, distance);
  }
  if (Math.abs(value) < 1) {
    return Math.round(value).toString();
  }
  const ten = Math.floor(Math.log10(Math.abs(value)));
  const three = Math.floor(ten / 3);
  const num = Math.round(value / Math.pow(10, three * 3));
  const suffix = PREFIXES[three] ?? "";
  return `${num} ${suffix}`.trim();
}

function tickLabel(value: number, step: number): string {
  let three = Math.abs(value) < 1 ? 0 : Math.min(Math.floor(Math.floor(Math.log10(Math.abs(value))) / 3), PREFIXES.length - 1);
  for (;;) {
    const unit = Math.pow(10, three * 3);
    // Rounded to `decimals` places of its unit, a label is off by at most half of 10^-decimals
    // units: a tenth of a step at most. The epsilon keeps a log10 that lands a hair above a whole
    // number from asking for one decimal more.
    const decimals = Math.min(Math.max(Math.ceil(Math.log10((5 * unit) / step) - 1e-9), 0), 20);
    const fixed = (value / unit).toFixed(decimals);
    const num = fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
    // 999.7 rounds to "1000"; it is "1 K".
    if (Math.abs(Number(num)) >= 1000 && three < PREFIXES.length - 1) {
      three += 1;
      continue;
    }
    return `${num === "-0" ? "0" : num} ${PREFIXES[three]}`.trim();
  }
}

/**
 * Meridian's Expenses donut ramp: a single-hue pink scale, darkest first. Kept as a named
 * export so a document that supplies no per-series colors still lands on the app's palette
 * instead of an ad-hoc rainbow.
 */
export const MERIDIAN_DONUT_COLORS = ["#df9eb8", "#e9c4da", "#f2d4e6", "#f8e2f0", "#feeef8"];

/** Meridian's two-series dashboard palette (Cashflow inflow/outflow, P&L positive/negative). */
export const MERIDIAN_SERIES_COLORS = ["#33a1ff", "#df9eb8", "#59ba8b", "#f2d14b", "#9c45e3", "#36baad"];

export const MERIDIAN_CHART_GRID_COLOR = "rgba(0, 0, 0, 0.2)";
export const MERIDIAN_CHART_FONT_COLOR = "#7c7c7c";

/** The least and the greatest of `values`, or 0 for none. `Math.min(...values)` throws for a long list. */
export function extentOf(values: readonly number[]): { min: number; max: number } {
  if (values.length === 0) return { min: 0, max: 0 };
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return { min, max };
}
