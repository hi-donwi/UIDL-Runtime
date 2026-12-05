import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { renderUIDocument } from "../renderDocument";
import { resolveContainerStyles, Container } from "../../components/primitives";
import type { UIDLDocument } from "../../types";

describe("Document Layout and Container Constraints", () => {
  it("resolves container styles correctly for constrained, narrow, full, and responsive padding", () => {
    const constrained = resolveContainerStyles({ container: "constrained", padding: "responsive", centered: true });
    expect(constrained.style?.maxWidth).toBe("80rem");
    expect(constrained.style?.padding).toBe("clamp(1.25rem, 3vw, 2.5rem)");
    expect(constrained.className).toContain("max-w-7xl");
    expect(constrained.className).toContain("mx-auto");

    const narrow = resolveContainerStyles({ container: "narrow", padding: "compact" });
    expect(narrow.style?.maxWidth).toBe("48rem");
    expect(narrow.className).toContain("max-w-3xl");
    expect(narrow.className).toContain("p-3");

    const custom = resolveContainerStyles({ maxWidth: "90rem", padding: "p-8", centered: false });
    expect(custom.style?.maxWidth).toBe("90rem");
    expect(custom.className).toContain("p-8");
    expect(custom.className).not.toContain("mx-auto");
  });

  it("Container primitive applies layout styles when props are provided", () => {
    const { container } = render(
      <Container container="constrained" padding="responsive" data-testid="test-container">
        <span>Content</span>
      </Container>
    );

    const div = container.querySelector("div");
    expect(div).toBeInTheDocument();
    expect(div?.style.maxWidth).toBe("80rem");
    expect(div?.style.padding).toBe("clamp(1.25rem, 3vw, 2.5rem)");
    expect(div?.className).toContain("max-w-7xl");
    expect(div?.className).toContain("mx-auto");
  });

  it("renderUIDocument wraps output with layout shell when document.layout is defined", () => {
    const doc: UIDLDocument = {
      version: "1.0.0",
      id: "test-doc",
      name: "Test Doc",
      layout: {
        container: "constrained",
        maxWidth: "80rem",
        padding: "responsive",
        centered: true,
      },
      root: {
        id: "root-1",
        type: "Text",
        props: { value: "Hello Layout" },
      },
    };

    const { container } = render(<>{renderUIDocument(doc)}</>);
    const shell = container.querySelector('[data-uidl-layout-shell="true"]');
    expect(shell).toBeInTheDocument();
    expect(shell?.getAttribute("style")).toContain("max-width: 80rem");
    expect(shell?.getAttribute("style")).toContain("clamp(1.25rem, 3vw, 2.5rem)");
  });

  it("UIDocumentRenderer applies layout shell when document.layout is present", () => {
    const doc: UIDLDocument = {
      version: "1.0.0",
      id: "renderer-doc",
      name: "Renderer Doc",
      layout: {
        container: "narrow",
        padding: "standard",
      },
      root: {
        id: "root-2",
        type: "Button",
        props: { label: "Click Me" },
      },
    };

    const { container } = render(<UIDocumentRenderer document={doc} />);
    const shell = container.querySelector('[data-uidl-layout-shell="true"]');
    expect(shell).toBeInTheDocument();
    expect(shell?.className).toContain("max-w-3xl");
    expect(shell?.className).toContain("p-6");
  });
});

describe("Row and Column lay out their children", () => {
  const rendered = (root: UIDLDocument["root"]) => {
    const doc: UIDLDocument = { version: "1.0.0", id: "flex-default", name: "Flex default", root };
    const { container } = render(<UIDocumentRenderer document={doc} />);
    return (id: string) => Array.from(container.querySelector(`[data-node-id="${id}"]`)?.classList ?? []);
  };

  it("lays out a Row as a flex row and a Column as a flex column by default", () => {
    const classes = rendered({
      id: "page",
      type: "Column",
      children: [
        { id: "bar", type: "Row", children: [{ id: "a", type: "Text", props: { value: "A" } }, { id: "b", type: "Text", props: { value: "B" } }] },
      ],
    });
    expect(classes("page")).toEqual(expect.arrayContaining(["flex", "flex-col"]));
    expect(classes("bar")).toEqual(expect.arrayContaining(["flex", "flex-row"]));
  });

  it("keeps the display and direction a document gives them", () => {
    const classes = rendered({
      id: "page",
      type: "Column",
      props: { className: "grid grid-cols-2 gap-4" },
      children: [
        { id: "stacked", type: "Row", props: { className: "flex-col md:flex-row" } },
        { id: "hidden", type: "Row", props: { className: "hidden md:flex" } },
        { id: "styled", type: "Column", style: { display: "grid" } },
      ],
    });
    expect(classes("page")).toEqual(expect.arrayContaining(["grid", "grid-cols-2", "gap-4"]));
    expect(classes("page")).not.toContain("flex");
    expect(classes("stacked")).toEqual(expect.arrayContaining(["flex", "flex-col", "md:flex-row"]));
    expect(classes("stacked")).not.toContain("flex-row");
    expect(classes("hidden")).toEqual(expect.arrayContaining(["hidden", "md:flex"]));
    expect(classes("hidden")).not.toContain("flex");
    expect(classes("styled")).toContain("grid");
    expect(classes("styled")).not.toContain("flex");
  });

  it("lets a Spacer keep the size a document gives it", () => {
    const classes = rendered({
      id: "page",
      type: "Column",
      children: [
        { id: "sign", type: "Spacer", style: { height: "h-14" } },
        { id: "fixed", type: "Spacer", props: { className: "flex-none" } },
      ],
    });
    // flex-1 would set flex-basis 0, which ignores the height in a flex column.
    expect(classes("sign")).toEqual(expect.arrayContaining(["flex-auto", "h-14"]));
    expect(classes("sign")).not.toContain("flex-1");
    expect(classes("fixed")).toContain("flex-none");
    expect(classes("fixed")).not.toContain("flex-auto");
  });
});
