import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RichText } from "../RichText";
import { richTextToPlainText, sanitizeRichTextUrl } from "../richTextParser";

describe("RichText (M2-U-R04a)", () => {
  it("renders headings, paragraphs, bold, italic, code, lists, and safe links", () => {
    const content = [
      "# Policy Overview",
      "",
      "Read **carefully** and *note* the `safe-mode` flag.",
      "Visit [Docs](https://example.com/docs) or [Home](/home) or [Top](#top).",
      "",
      "- First item",
      "- Second item",
      "",
      "1. Step one",
      "2. Step two",
    ].join("\n");

    const { container } = render(<RichText value={content} />);

    expect(screen.getByRole("heading", { level: 1, name: "Policy Overview" })).toBeInTheDocument();
    expect(container.querySelector("strong")?.textContent).toBe("carefully");
    expect(container.querySelector("em")?.textContent).toBe("note");
    expect(container.querySelector("code")?.textContent).toBe("safe-mode");
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(2);

    const links = Array.from(container.querySelectorAll("a"));
    expect(links).toHaveLength(3);
    expect(links[0]).toHaveAttribute("href", "https://example.com/docs");
    expect(links[0]).toHaveAttribute("rel", "noopener noreferrer");
    expect(links[1]).toHaveAttribute("href", "/home");
    expect(links[2]).toHaveAttribute("href", "#top");
  });

  it("renders structured block arrays safely", () => {
    const { container } = render(
      <RichText
        value={[
          { type: "heading", level: 3, inlines: [{ type: "text", text: "Section" }] },
          {
            type: "paragraph",
            inlines: [
              { type: "bold", text: "Safe" },
              { type: "text", text: " " },
              { type: "link", text: "Bad", href: "javascript:alert(1)" },
              { type: "text", text: " " },
              { type: "link", text: "Good", href: "https://ok.example/" },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByRole("heading", { level: 3, name: "Section" })).toBeInTheDocument();
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "https://ok.example/");
    expect(container.textContent).toContain("Bad");
  });

  it("blocks XSS payloads in raw HTML, inline handlers, javascript:, and data: links", () => {
    const payloads = [
      "<script>alert(1)</script>",
      '<img src="x" onerror="alert(1)">',
      '<a href="javascript:alert(1)">Click</a>',
      "[BadJS](javascript:alert(1))",
      "[BadData](data:text/html,<script>alert(1)</script>)",
      "[BadProto](//evil.example/payload)",
      "data:text/html,<script>alert(1)</script>",
    ].join("\n\n");

    const { container } = render(<RichText value={payloads} />);

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    for (const el of Array.from(container.querySelectorAll("*"))) {
      for (const attr of Array.from(el.attributes)) {
        expect(attr.name).not.toMatch(/^on/i);
        expect(attr.value).not.toMatch(/^\s*(javascript|data|vbscript):/i);
      }
    }
    expect(container.textContent).toContain("BadJS");
    expect(container.textContent).not.toContain("BadJS)");
    expect(container.textContent).toContain("BadData");
    expect(container.textContent).not.toContain("BadData</script>");
    expect(container.textContent).toContain("<script>alert(1)</script>");
  });

  it("sanitizes URLs strictly and produces plain text fallback", () => {
    expect(sanitizeRichTextUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(sanitizeRichTextUrl("http://example.com")).toBe("http://example.com/");
    expect(sanitizeRichTextUrl("/docs/guide")).toBe("/docs/guide");
    expect(sanitizeRichTextUrl("#section")).toBe("#section");
    expect(sanitizeRichTextUrl("javascript:alert(1)")).toBeUndefined();
    expect(sanitizeRichTextUrl("java\tscript:alert(1)")).toBeUndefined();
    expect(sanitizeRichTextUrl("data:text/html,hi")).toBeUndefined();
    expect(sanitizeRichTextUrl("vbscript:msgbox(1)")).toBeUndefined();
    expect(sanitizeRichTextUrl("https://user:pass@example.com")).toBeUndefined();
    expect(sanitizeRichTextUrl("//evil.example")).toBeUndefined();
    expect(sanitizeRichTextUrl("/\\evil.example")).toBeUndefined();

    expect(richTextToPlainText("# Title\n\nHello [world](https://example.com)")).toBe("Title\nHello world");
  });
});
