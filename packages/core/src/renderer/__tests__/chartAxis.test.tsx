import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { MeridianBarChart, MeridianLineChart } from "../../components/charts";
import type { UIDLDocument } from "../../types";

/**
 * The y axis of the bar and line charts. Its labels are its ticks, four equal steps from the
 * lowest value to the highest, and each says which tick it is: rounding every label to a whole
 * number of thousands printed 1500 as "2 K", next to 2000's "2 K".
 */

/** The y labels in `container`, bottom to top. */
function yLabels(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('svg text[text-anchor="end"]'), (text) => text.textContent ?? "");
}

describe.each(["bar", "line"])("Chart (%s), y axis", (chartType) => {
  it("labels each tick apart from its neighbours", () => {
    const document: UIDLDocument = {
      version: "1.0.0",
      id: `axis-${chartType}`,
      name: "Axis",
      root: {
        id: "chart",
        type: "Chart",
        props: {
          chartType,
          xKey: "month",
          yKey: "amount",
          rows: [
            { month: "Jan", amount: 1000 },
            { month: "Feb", amount: 1500 },
            { month: "Mar", amount: 2000 },
          ],
        },
      },
    };
    const { container } = render(<UIDocumentRenderer document={document} />);
    expect(yLabels(container)).toEqual(["0", "500", "1 K", "1.5 K", "2 K"]);
  });
});

describe.each([
  ["MeridianBarChart", MeridianBarChart],
  ["MeridianLineChart", MeridianLineChart],
] as const)("%s", (_name, Chart) => {
  it("prints what a formatY from the host returns, and calls it with the tick value only", () => {
    const formatY = vi.fn((value: number) => `${value} units`);
    const { container } = render(<Chart points={[[1000, 1500, 2000]]} formatY={formatY} />);
    expect(yLabels(container)).toEqual(["0 units", "500 units", "1000 units", "1500 units", "2000 units"]);
    expect(new Set(formatY.mock.calls.map((call) => call.length))).toEqual(new Set([1]));
  });
});
