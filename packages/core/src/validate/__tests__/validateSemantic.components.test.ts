import { describe, expect, it } from "vitest";
import { defaultWidgets } from "../../registry/defaults";
import { createRegistry } from "../../registry/registry";
import type { UIDLDocument } from "../../types";
import { validateUidlSemantic, type SemanticIssue, type SemanticValidationOptions } from "../validateSemantic";

/** A page with one node of each of `types`: `node-0`, `node-1` and so on. */
function pageOf(...types: string[]): UIDLDocument {
  return {
    version: "1.0.0",
    id: "doc",
    name: "Doc",
    root: { id: "page", type: "Column", children: types.map((type, index) => ({ id: `node-${index}`, type })) },
  };
}

function unknownTypes(document: UIDLDocument, options: SemanticValidationOptions = {}): SemanticIssue[] {
  return validateUidlSemantic(document, { strictComponents: true, ...options }).issues.filter(
    (issue) => issue.code === "UNKNOWN_COMPONENT_TYPE",
  );
}

/** Whether the renderer finds a widget for `type` in a registry the host has not added to. */
function isRegistered(type: string): boolean {
  return createRegistry().has(type);
}

describe("validateUidlSemantic: component types under strictComponents", () => {
  it("accepts every type the default registry holds", () => {
    const types = defaultWidgets.map((widget) => widget.type);

    expect(unknownTypes(pageOf(...types))).toEqual([]);
  });

  it("accepts a slot, which the renderer hands to a component of the host as it does a custom node", () => {
    expect(unknownTypes(pageOf("slot", "custom"))).toEqual([]);
  });

  it.each(["Card", "Heading", "Paragraph", "Input", "DatePicker", "Table", "Avatar", "MeridianBarChart", "QRCodeSVG"])(
    "reports %s, for which the default registry has no widget",
    (type) => {
      expect(isRegistered(type)).toBe(false);
      expect(unknownTypes(pageOf(type))).toEqual([
        {
          code: "UNKNOWN_COMPONENT_TYPE",
          message: `Component type "${type}" is not recognized in component catalog`,
          path: "root.children[0].type",
          nodeId: "node-0",
        },
      ]);
    },
  );

  it.each([
    ["datatable", "DataTable"],
    ["data-table", "DataTable"],
    ["BUTTON", "Button"],
    ["textField", "TextField"],
  ])("reports %s, which the registry does not find, and names the spelling it holds", (type, registered) => {
    expect(isRegistered(type)).toBe(false);
    expect(isRegistered(registered)).toBe(true);
    expect(unknownTypes(pageOf(type)).map((issue) => issue.message)).toEqual([
      `Component type "${type}" is not recognized in component catalog. A type is matched as it is written, and the catalog holds "${registered}".`,
    ]);
  });

  it("checks no type unless strictComponents is set", () => {
    expect(validateUidlSemantic(pageOf("Card", "datatable")).issues).toEqual([]);
  });

  describe("with the catalog of a host in knownComponents", () => {
    it("accepts a type the set holds as the registry does, as it is written", () => {
      const knownComponents = new Set(["Column", "HostToggle"]);

      expect(unknownTypes(pageOf("HostToggle"), { knownComponents })).toEqual([]);
    });

    it("accepts a type the set holds in lower case without punctuation, as it did before", () => {
      const knownComponents = new Set(["column", "hosttoggle"]);

      expect(unknownTypes(pageOf("HostToggle", "host-toggle"), { knownComponents })).toEqual([]);
    });

    it("takes the set in place of the default catalog", () => {
      const knownComponents = new Set(["Column", "HostToggle"]);

      expect(unknownTypes(pageOf("Button", "HostToggle"), { knownComponents }).map((issue) => [issue.nodeId, issue.message])).toEqual([
        ["node-0", 'Component type "Button" is not recognized in component catalog'],
      ]);
    });
  });
});
