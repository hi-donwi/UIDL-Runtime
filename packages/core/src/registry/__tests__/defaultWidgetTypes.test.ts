import { describe, expect, it } from "vitest";
import { defaultWidgets } from "../defaults";
import { DEFAULT_WIDGET_TYPES } from "../defaultWidgetTypes";

describe("DEFAULT_WIDGET_TYPES", () => {
  it("names every widget of the default registry, in the order of the registry", () => {
    expect([...DEFAULT_WIDGET_TYPES]).toEqual(defaultWidgets.map((widget) => widget.type));
  });
});
