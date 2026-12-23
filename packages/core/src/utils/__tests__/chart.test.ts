import { describe, expect, it } from "vitest";
import { extentOf, prefixFormat } from "../chart";

/**
 * The ticks of a Meridian chart's y axis: `divisions` equal steps from `from` to `to`, computed
 * as the chart computes them.
 */
function ticks(from: number, to: number, divisions = 4): { values: number[]; step: number } {
  const values = Array.from({ length: divisions + 1 }, (_, i) => (i * (to - from)) / divisions + from);
  return { values, step: (to - from) / divisions };
}

/** The labels the chart prints for those ticks by default. */
function axis(from: number, to: number, divisions = 4): string[] {
  const { values, step } = ticks(from, to, divisions);
  return values.map((value) => prefixFormat(value, step));
}

const UNITS: Record<string, number> = { "": 1, K: 1e3, M: 1e6, B: 1e9, T: 1e12, Q: 1e15, P: 1e18 };

/** The number a label stands for: "1.5 K" is 1500. */
function valueOf(label: string): number {
  const [number, prefix = ""] = label.split(" ");
  return Number(number) * (UNITS[prefix] ?? Number.NaN);
}

describe("prefixFormat", () => {
  it("rounds a value to a whole number of its unit when it is given no step", () => {
    expect([0.4, 999, 1500, -2600, 12_400_000, 3_000_000_000].map((value) => prefixFormat(value))).toEqual([
      "0",
      "999",
      "2 K",
      "-3 K",
      "12 M",
      "3 B",
    ]);
  });

  it("keeps the decimals that the step between two ticks needs", () => {
    expect(axis(0, 2000)).toEqual(["0", "500", "1 K", "1.5 K", "2 K"]);
    expect(axis(-500, 3500)).toEqual(["-500", "500", "1.5 K", "2.5 K", "3.5 K"]);
    expect(axis(0, 10_000)).toEqual(["0", "2.5 K", "5 K", "7.5 K", "10 K"]);
    expect(axis(0, 1234)).toEqual(["0", "309", "617", "926", "1.23 K"]);
    expect(axis(0, 12_000_000)).toEqual(["0", "3 M", "6 M", "9 M", "12 M"]);
    expect(axis(0, 1)).toEqual(["0", "0.25", "0.5", "0.75", "1"]);
  });

  it("writes a value that rounds to a thousand of its unit in the next unit", () => {
    expect(axis(0, 3998)).toEqual(["0", "1 K", "2 K", "3 K", "4 K"]);
  });

  it("labels each tick apart from the others, within a tenth of a step of its value", () => {
    const failures: string[] = [];
    for (let size = 0.37; size < 5e15; size *= 1.9) {
      // The chart clamps its range through zero: it holds 0 whatever the data.
      for (const [from, to] of [
        [0, size],
        [-size / 3, size],
        [-size, 0],
      ]) {
        for (const divisions of [2, 4, 5]) {
          const { values, step } = ticks(from, to, divisions);
          const labels = values.map((value) => prefixFormat(value, step));
          if (new Set(labels).size !== labels.length) failures.push(`${from}..${to} in ${divisions}: ${labels.join(", ")}`);
          values.forEach((value, i) => {
            if (!(Math.abs(valueOf(labels[i]) - value) <= (step / 10) * (1 + 1e-9))) {
              failures.push(`${value} as "${labels[i]}", ticks ${step} apart`);
            }
          });
        }
      }
    }
    expect(failures).toEqual([]);
  });
});

describe("extentOf", () => {
  it("gives the least and the greatest value, and 0 for no values", () => {
    expect(extentOf([3, -2, 8])).toEqual({ min: -2, max: 8 });
    expect(extentOf([])).toEqual({ min: 0, max: 0 });
  });

  it("reads a series longer than a call takes arguments", () => {
    expect(extentOf(Array.from({ length: 1_000_000 }, (_, i) => i))).toEqual({ min: 0, max: 999_999 });
  });
});
