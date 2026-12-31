import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { Sidebar } from "../shell/Sidebar";

/** A 400px window onto a longer menu whose entries are 40px high; `aria-current` marks one. */
function mockGeometry() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.tagName === "ASIDE") return new DOMRect(0, 0, 256, 400);
    const scrolled = this.closest("aside")?.scrollTop ?? 0;
    return new DOMRect(0, Number(this.getAttribute("data-top")) - scrolled, 240, 40);
  });
}

const menu = (current: number, collapsible = true) => (
  <Sidebar collapsible={collapsible} style={{ scrollPaddingBottom: "100px" }}>
    {[0, 270, 800, 1000].map((top, index) => (
      <button key={top} data-top={top} aria-current={index === current ? "page" : undefined}>{`Entry ${index}`}</button>
    ))}
  </Sidebar>
);

afterEach(() => vi.restoreAllMocks());

describe("Sidebar current entry", () => {
  it.each([true, false])("brings an entry below the window to its middle (collapsible: %s)", (collapsible) => {
    mockGeometry();
    const { container } = render(menu(2, collapsible));
    // The entry's centre (820) lands on the centre of the 300px that nothing covers.
    expect(container.querySelector("aside")!.scrollTop).toBe(670);
  });

  it("treats an entry under the covered foot as out of view, and leaves a visible one alone", () => {
    mockGeometry();
    expect(render(menu(1)).container.querySelector("aside")!.scrollTop).toBe(140);
    expect(render(menu(0)).container.querySelector("aside")!.scrollTop).toBe(0);
  });

  it("keeps the reader's place until the current entry changes", () => {
    mockGeometry();
    const { container, rerender } = render(menu(2));
    const aside = container.querySelector("aside")!;
    aside.scrollTop = 30;
    rerender(menu(2));
    expect(aside.scrollTop).toBe(30);
    rerender(menu(3));
    expect(aside.scrollTop).toBe(870);
  });
});
