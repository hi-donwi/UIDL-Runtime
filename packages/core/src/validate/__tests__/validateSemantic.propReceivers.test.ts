import { describe, expect, it } from "vitest";
import { defaultWidgets } from "../../registry/defaults";
import { refusedPropReason } from "../../renderer/documentProps";
import { propReceiverOf } from "../../renderer/propReceiver";
import type { UIDLDocument } from "../../types";
import { validateUidlSemantic } from "../validateSemantic";

/** One name for each part of the rule, and one that every widget receives. */
const PROBES = ["dangerouslySetInnerHTML", "ref", "onLabel", "is", "form", "command", "action", "label"];

/** The widgets a node reaches through the registry. A `custom` node is rendered by a component of the host. */
const REGISTERED = defaultWidgets.filter((widget) => widget.type !== "custom");

function documentWith(type: string, prop: string): UIDLDocument {
  return { version: "1.0.0", id: "doc", name: "Doc", root: { id: "widget", type, props: { [prop]: "value" } } };
}

/**
 * The renderer knows the widget it hands props to by its component, the validator by the type
 * of the node. Both must come to the same rule for every widget of the default registry.
 */
describe("validateUidlSemantic: the widget that receives a node's props", () => {
  it.each(REGISTERED.map((widget) => [widget.type, widget.component] as const))(
    "reports for a %s what the renderer holds back from its component",
    (type, component) => {
      for (const name of PROBES) {
        const reason = refusedPropReason(name, "value", "literal", propReceiverOf(component));
        const reported = validateUidlSemantic(documentWith(type, name))
          .issues.filter((issue) => issue.code === "HELD_BACK_PROP")
          .map((issue) => issue.message);

        expect(reported, `${type}.${name}`).toEqual(reason === undefined ? [] : [`Prop "${name}" is not passed on, because ${reason}.`]);
      }
    },
  );

  it("takes a component that the default registry does not hold for a widget of the host", () => {
    expect(propReceiverOf(() => null)).toBe("host");
    expect(propReceiverOf(undefined)).toBe("host");
  });
});
