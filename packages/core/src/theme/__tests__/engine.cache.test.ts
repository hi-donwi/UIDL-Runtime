import { describe, expect, it } from "vitest";
import { defaultDarkTheme, defaultLightTheme } from "../presets";
import { renderNode } from "../../renderer/RenderNode";
import type { Theme, UIDLNode } from "../../types";

/**
 * A copy of `theme` that counts how often its colour tokens are listed in full. Building a
 * theme engine lists them once; resolving a style against an engine looks them up by name.
 */
function countingTheme(theme: Theme): { theme: Theme; listings: () => number } {
  let listings = 0;
  const color = new Proxy(theme.primitives.color, {
    ownKeys(target) {
      listings += 1;
      return Reflect.ownKeys(target);
    },
  });
  return { theme: { ...theme, primitives: { ...theme.primitives, color } }, listings: () => listings };
}

function page(count: number): UIDLNode {
  return {
    id: "page",
    type: "Column",
    style: { padding: "p-4", background: "{primitives.color.primary}" },
    children: Array.from({ length: count }, (_, i) => ({
      id: `text-${i}`,
      type: "Text",
      props: { value: `Line ${i}` },
      style: { color: "{primitives.color.on-surface}" },
    })),
  };
}

describe("the theme engine of a render", () => {
  it("is built once for a theme, however many nodes the theme styles", () => {
    const { theme, listings } = countingTheme(defaultLightTheme);

    renderNode(page(30), { theme });

    expect(listings()).toBe(1);
  });

  it("is built once for a theme, however often the theme is rendered", () => {
    const { theme, listings } = countingTheme(defaultLightTheme);

    renderNode(page(5), { theme });
    renderNode(page(5), { theme });
    renderNode(page(5), { theme });

    expect(listings()).toBe(1);
  });

  it("is a theme's own: another theme object gets an engine of its own", () => {
    const light = countingTheme(defaultLightTheme);
    const dark = countingTheme(defaultDarkTheme);

    renderNode(page(5), { theme: light.theme });
    renderNode(page(5), { theme: dark.theme });

    expect(light.listings()).toBe(1);
    expect(dark.listings()).toBe(1);
  });

  it("styles a node as an engine built for that render alone would", () => {
    type Rendered = { props: { className?: string; style?: unknown } };
    const { theme } = countingTheme(defaultLightTheme);
    renderNode(page(3), { theme });

    const kept = renderNode(page(3), { theme }) as Rendered;
    const fresh = renderNode(page(3), { theme: { ...defaultLightTheme } }) as Rendered;

    expect(kept.props.className).toBe("p-4");
    expect(kept.props.style).toEqual({ backgroundColor: "var(--color-primary)" });
    expect(kept.props.className).toBe(fresh.props.className);
    expect(kept.props.style).toEqual(fresh.props.style);
  });
});
