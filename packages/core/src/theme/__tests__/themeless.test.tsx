import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { defaultLightTheme } from "../presets";
import { renderNode } from "../../renderer/RenderNode";
import type { Theme } from "../../types/theme";
import type { UIDLNode } from "../../types";

/** Renders one box, with no theme unless one is passed. */
function box(style: UIDLNode["style"], theme?: Theme) {
  const { container } = render(<>{renderNode({ id: "box", type: "Container", style }, { theme })}</>);
  return container.querySelector<HTMLElement>('[data-node-id="box"]')!;
}

describe("a node's style, rendered with no theme", () => {
  const classes: UIDLNode["style"] = {
    color: "text-red-500",
    fontSize: "text-xs",
    borderRadius: "rounded-lg",
    borderWidth: "border",
    borderColor: "border-red-500",
    shadow: "shadow-lg",
    opacity: 50,
    zIndex: 10,
  };

  const responsive: UIDLNode["style"] = {
    display: { base: "hidden", md: "flex" },
    flexDirection: { base: "column", md: "row" },
    width: { base: "w-full", md: "w-64" },
    borderWidth: { md: "border-r" },
  };

  it("applies the classes it names", () => {
    expect([...box(classes).classList]).toEqual(
      expect.arrayContaining(["text-red-500", "text-xs", "rounded-lg", "border", "border-red-500", "shadow-lg", "opacity-50", "z-10"]),
    );
  });

  it("applies responsive values", () => {
    expect([...box(responsive).classList]).toEqual(
      expect.arrayContaining(["hidden", "md:flex", "flex-col", "md:flex-row", "w-full", "md:w-64", "md:border-r"]),
    );
  });

  it("gives the same classes as a render with a theme", () => {
    for (const style of [classes, responsive]) {
      expect(box(style).className).toBe(box(style, defaultLightTheme).className);
    }
  });

  it("applies a numeric font weight", () => {
    expect(box({ fontWeight: 600 }).style.fontWeight).toBe("600");
    expect(box({ fontWeight: { base: 700 } }).style.fontWeight).toBe("700");
  });

  it("turns a raw background into an arbitrary-value class", () => {
    expect([...box({ background: "#fafafa" }).classList]).toContain("bg-[#fafafa]");
    expect([...box({ background: { base: "bg-white", md: "#000000" } }).classList]).toEqual(
      expect.arrayContaining(["bg-white", "md:bg-[#000000]"]),
    );
  });

  // A variable nothing defines would reset the widget's own colour, corners or shadow, so a
  // token reference waits for the theme that names it.
  it("leaves token references to a theme", () => {
    const element = box({
      color: "{primitives.color.primary}",
      background: "{primitives.color.surface}",
      borderRadius: "{primitives.radius.md}",
      shadow: "{primitives.shadow.md}",
      fontWeight: "{primitives.font.weight-bold}",
      typography: "{semantics.typography.headline-medium}",
    } as never);

    expect(element.className).not.toContain("{");
    expect(element.getAttribute("style")).toBeNull();
  });

  // Generated documents pair a border width class with a border colour token. A line with no
  // colour is drawn in the text colour, so the stylesheet's border colour stands in.
  it("colours a border from the stylesheet when its colour is a token reference", () => {
    const element = box({ borderWidth: "border", borderColor: "{primitives.color.border-hover}" });

    expect(element.getAttribute("style")).toBe(
      "border-color: var(--color-border-hover, var(--color-border, currentColor));",
    );
  });
});
