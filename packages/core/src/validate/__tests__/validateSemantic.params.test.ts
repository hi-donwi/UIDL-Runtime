import { describe, expect, it } from "vitest";
import { DocumentSchema } from "../../schemas/document";
import type { UIDLDefinition, UIDLDocument, UIDLNode } from "../../types";
import { validateUidlSemantic } from "../validateSemantic";

function documentOf(children: UIDLNode[], definitions: Record<string, unknown>): UIDLDocument {
  return { version: "1.0", id: "doc", name: "Doc", root: { id: "page", type: "Column", children }, definitions: definitions as Record<string, UIDLDefinition> };
}

/** The issues of a document as `CODE path`. */
function issuesOf(children: UIDLNode[], definitions: Record<string, unknown>): string[] {
  return validateUidlSemantic(documentOf(children, definitions)).issues.map((issue) => `${issue.code} ${issue.path}`);
}

const field: UIDLDefinition = {
  id: "field",
  type: "Column",
  description: "A labelled value",
  params: {
    label: { type: "string", required: true },
    tone: { type: "string", enum: ["calm", "loud"], default: "calm" },
    path: { type: "string", default: "state.x" },
    rows: { type: "array" },
    onSave: { type: "action", default: [] },
  },
  variants: { tone: { loud: { value: { style: { fontWeight: "font-bold" }, props: { weight: { $bind: "param.tone" } } } } } },
  children: [
    { id: "value", type: "Text", props: { value: { $bind: "param.label" } } },
    { id: "row", type: "Text", repeat: { dataSource: { $bind: "param.rows" } } },
    {
      id: "save",
      type: "Button",
      visibility: { condition: { op: "eq", left: { path: "param.tone" }, right: { literal: "calm" } } },
      events: { click: [{ setState: { path: { $bind: "param.path" }, value: { $bind: "event.value" } } }, { $bind: "param.onSave" }] },
    },
  ],
};

const instance = (args?: Record<string, unknown>, more: Partial<UIDLNode> = {}): UIDLNode => ({ id: "one", type: "Column", componentId: "field", args, ...more });

describe("validateUidlSemantic · the parameters of a component", () => {
  it("accepts a component that uses all of them, and the schema keeps them", () => {
    const document = documentOf([instance({ label: { $bind: "state.name" }, rows: [1], onSave: { showSnackbar: { message: "Saved" } } })], { field });
    expect(validateUidlSemantic(document).issues).toEqual([]);
    expect(DocumentSchema.parse(document)).toEqual(document);
  });

  it("reports what an instance gives wrongly", () => {
    expect(issuesOf([instance({ label: 4, colour: "red", tone: "quiet", rows: {}, onSave: { $bind: "state.actions" } })], { field })).toEqual([
      "INVALID_ARGUMENT root.children[0].args.label",
      "UNKNOWN_PARAM root.children[0].args.colour",
      "INVALID_ARGUMENT root.children[0].args.tone",
      "INVALID_ARGUMENT root.children[0].args.rows",
      "INVALID_ARGUMENT root.children[0].args.onSave",
    ]);
    expect(issuesOf([instance()], { field })).toEqual(["INVALID_ARGUMENT root.children[0]"]);
    expect(issuesOf([{ id: "x", type: "Text", args: { label: "x" } }], {})).toEqual(["INVALID_ARGUMENT root.children[0].args"]);
  });

  it("checks the actions an instance gives, and the default ones", () => {
    expect(issuesOf([instance({ label: "x", onSave: [{ shout: {} }] })], { field })).toEqual(["UNKNOWN_ACTION_TYPE root.children[0].args.onSave[0]"]);
    const definition = { id: "d", type: "Text", params: { onSave: { type: "action", default: { setState: { path: "$data.x", value: 1 } } } } };
    expect(issuesOf([], { d: definition })).toEqual(["INVALID_STATE_PATH definitions.d.params.onSave.default.setState.path"]);
  });

  it("reports a parameter that is read where nothing replaces it", () => {
    expect(issuesOf([{ id: "x", type: "Text", props: { value: { $bind: "param.label" } } }], {})).toEqual(["INVALID_BINDING_SCOPE root.children[0].props.value"]);
    const definition = {
      id: "d",
      type: "Text",
      params: { tone: { type: "string" }, onSave: { type: "action" } },
      style: { color: { $bind: "param.tone" } },
      props: { value: { $bind: "param.missing" }, options: [{ label: { $bind: "param.tone" } }], label: { $bind: "param.onSave" }, text: { $bind: "param.__proto__.x" } },
      events: { click: [{ $bind: "param.tone" }] },
    };
    expect(issuesOf([], { d: definition })).toEqual([
      "UNKNOWN_PARAM definitions.d.props.value",
      "INVALID_PARAM definitions.d.props.options[0].label",
      "INVALID_PARAM definitions.d.props.label",
      "RESERVED_PATH_SEGMENT definitions.d.props.text",
      "INVALID_PARAM definitions.d.style.color",
      "INVALID_PARAM definitions.d.events.click[0]",
    ]);
  });

  it("reports a parameter inside a value that an action does not look into", () => {
    const name = { $bind: "param.name" };
    const definition = {
      id: "d",
      type: "Button",
      params: { name: { type: "string" } },
      events: { onClick: [{ command: { name: "save", payload: { name } } }, { setState: { path: "state.x", value: { name } } }] },
    };
    expect(issuesOf([], { d: definition })).toEqual(["INVALID_PARAM definitions.d.events.onClick[1].setState.value.name"]);
  });

  it("reports a parameter that is declared wrongly", () => {
    const params = {
      "a.b": { type: "string" },
      constructor: { type: "string" },
      size: { type: "text" },
      count: { type: "number", enum: ["1"], default: "1" },
      tone: { type: "string", enum: ["a"], default: "b" },
      name: { type: "string", default: { $bind: "state.name" } },
      id: { type: "string", required: true, default: "x" },
    };
    expect(issuesOf([], { d: { id: "d", type: "Text", params } })).toEqual([
      "INVALID_PARAM definitions.d.params.a.b",
      "INVALID_PARAM definitions.d.params.constructor",
      "INVALID_PARAM definitions.d.params.size",
      "INVALID_PARAM definitions.d.params.count.enum",
      "INVALID_PARAM definitions.d.params.count.default",
      "INVALID_PARAM definitions.d.params.tone.default",
      "INVALID_PARAM definitions.d.params.name.default",
      "INVALID_PARAM definitions.d.params.id.default",
    ]);
  });

  it("reports a variant for what the component does not have", () => {
    const definition = {
      id: "d",
      type: "Text",
      params: { tone: { type: "string", enum: ["a"] }, busy: { type: "boolean" }, name: { type: "string" } },
      variants: {
        name: { x: {} },
        gone: {},
        tone: { b: {}, a: { nowhere: {}, d: { children: [] } } },
        busy: { true: { d: { props: { value: { $bind: "user.name" } } } } },
      },
    };
    expect(issuesOf([], { d: definition })).toEqual([
      "INVALID_VARIANT definitions.d.variants.name",
      "INVALID_VARIANT definitions.d.variants.gone",
      "INVALID_VARIANT definitions.d.variants.tone.b",
      "INVALID_VARIANT definitions.d.variants.tone.a.nowhere",
      "INVALID_VARIANT definitions.d.variants.tone.a.d",
      "INVALID_BINDING_SCOPE definitions.d.variants.busy.true.d.props.value",
    ]);
  });

  it("takes no other record as the rows of a repeat", () => {
    expect(issuesOf([{ id: "x", type: "Text", repeat: { dataSource: { $bind: "state.rows" } } }], {})).toEqual([
      "MALFORMED_BINDING root.children[0].repeat.dataSource",
    ]);
  });
});
