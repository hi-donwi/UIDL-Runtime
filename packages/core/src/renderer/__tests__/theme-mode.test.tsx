import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { renderUIDocument } from "../renderDocument";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { meridianDarkTheme, meridianLightTheme } from "../../theme/meridianPreset";
import type { UIDLDocument } from "../../types";

// The widgets' `dark:` classes apply under the stylesheet's `.dark` class. A dark theme puts it
// on the root's element, so the widgets follow the theme as its tokens do.
const document: UIDLDocument = {
  version: "1.0.0",
  id: "doc",
  name: "Doc",
  root: {
    id: "root",
    type: "Column",
    style: { padding: "p-4" },
    children: [{ id: "title", type: "Text", props: { value: "Invoices" } }],
  },
};

const rootOf = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-node-id="root"]')!;

describe("the theme's mode on the root's element", () => {
  it("puts the dark class on the root of a document rendered with a dark theme", () => {
    const mounted = render(<UIDocumentRenderer document={document} theme={meridianDarkTheme} />);
    const rendered = render(<>{renderUIDocument(document, { theme: meridianDarkTheme })}</>);
    for (const { container } of [mounted, rendered]) {
      const root = rootOf(container);
      expect(root.classList.contains("dark")).toBe(true);
      // The root keeps its own classes, and the theme's tokens.
      expect(root.classList.contains("p-4")).toBe(true);
      expect(root.style.getPropertyValue("--color-background")).toBe(meridianDarkTheme.primitives.color.background);
    }
  });

  it("puts no dark class on the root of a document rendered with a light theme or none", () => {
    const light = render(<UIDocumentRenderer document={document} theme={meridianLightTheme} />);
    const none = render(<UIDocumentRenderer document={document} />);
    for (const { container } of [light, none]) {
      expect(rootOf(container).classList.contains("dark")).toBe(false);
    }
  });
});
