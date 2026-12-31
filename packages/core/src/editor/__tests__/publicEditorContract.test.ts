import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import {
  DOCUMENT_PROPERTY_DESCRIPTORS,
  NODE_PROPERTY_DESCRIPTORS,
  NODE_PROPERTY_GROUPS,
  NODE_PROPERTY_SCHEMAS,
  StyleIntentSchema,
  isEditorRevisionCurrent,
  renderUIDocument,
} from "../../index";

describe("public editor contract exports (M3-U-R07b)", () => {
  it("pairs each descriptor group with its exported Zod schema", () => {
    expect(NODE_PROPERTY_DESCRIPTORS.map(({ key }) => key)).toEqual(NODE_PROPERTY_GROUPS);
    expect(Object.keys(NODE_PROPERTY_SCHEMAS)).toEqual(NODE_PROPERTY_GROUPS);
    expect(StyleIntentSchema.safeParse({ gap: "gap-4", color: "{primitives.color.primary}" }).success).toBe(true);
    expect(StyleIntentSchema.safeParse({ padding: { base: "p-4", md: "p-6", lg: "p-8" } }).success).toBe(true);
    expect(NODE_PROPERTY_SCHEMAS.style.safeParse({ unknownStyle: "value" }).success).toBe(false);
    expect(NODE_PROPERTY_SCHEMAS.style.safeParse({ padding: { base: "p-4", md: "p-6" } }).success).toBe(true);
    expect(NODE_PROPERTY_SCHEMAS.responsive.safeParse({ padding: { md: "p-4" } }).success).toBe(true);
    for (const rejected of [
      {}, { md: { padding: "p-4" } }, { sm: "gap-2" }, { padding: "p-4" }, { padding: {} },
      { padding: { "3xl": "p-4" } }, { nope: { md: "p-4" } }, { typography: { md: "x" } },
      { flexDirection: { md: "diagonal" } }, { zIndex: { md: "10" } }, { opacity: { md: 2 } },
      { background: { md: "url(https://example.test/x)" } },
    ]) {
      expect(NODE_PROPERTY_SCHEMAS.responsive.safeParse(rejected).success, JSON.stringify(rejected)).toBe(false);
    }
    expect(NODE_PROPERTY_SCHEMAS.visibility.safeParse({ condition: true, breakpoints: ["mobile"] }).success).toBe(true);
    expect(NODE_PROPERTY_SCHEMAS.bindings.safeParse({ title: { $bind: "state.title" } }).success).toBe(true);
    expect(NODE_PROPERTY_SCHEMAS.events.safeParse({ onClick: [{ command: { name: "member.open" } }] }).success).toBe(true);
    expect(NODE_PROPERTY_SCHEMAS.repeat.safeParse({ dataSource: "rows", maxItems: 50 }).success).toBe(true);
    expect(NODE_PROPERTY_SCHEMAS.repeat.safeParse({ dataSource: "rows", maxItems: 501 }).success).toBe(false);
  });

  it("accepts only responsive values that reach the rendered class list", () => {
    const responsive = NODE_PROPERTY_SCHEMAS.responsive.parse({
      padding: { base: "p-2", md: "p-6" },
      flexDirection: { lg: "row" },
    });
    const element = renderUIDocument({
      version: "1.0.0",
      id: "responsive-contract",
      name: "Responsive contract",
      root: { id: "root", type: "Column", responsive },
    }) as ReactElement<{ className: string }>;

    expect(element.props.className.split(" ")).toEqual(expect.arrayContaining(["p-2", "md:p-6", "lg:flex-row"]));
  });

  it("exposes document descriptors and a fail-closed revision compare helper", () => {
    expect(DOCUMENT_PROPERTY_DESCRIPTORS.map(({ key }) => key)).toContain("presentationPreset");
    expect(isEditorRevisionCurrent("rev-2", "rev-2")).toBe(true);
    expect(isEditorRevisionCurrent("rev-2", "rev-3")).toBe(false);
    expect(isEditorRevisionCurrent(undefined, "rev-3")).toBe(false);
    expect(isEditorRevisionCurrent("rev-2", undefined)).toBe(false);
  });
});
