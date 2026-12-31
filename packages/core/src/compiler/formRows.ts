/*
 * The rows of a generated form and settings page: a label column and a control column, one
 * column on a phone. The look is the `uidl-form-*` rules of the runtime's stylesheet.
 */
import type { UIDLNode } from "../types";

const NAMEABLE_CONTROLS = new Set(["TextField", "Textarea", "Select", "RadioGroup", "Checkbox", "Switch", "Slider"]);

/**
 * A row prints the label in its start column, so the control must not print it again, but a
 * control with no name of its own reaches assistive tech as an unnamed input. It is named with
 * `aria-label`, also when it sits inside a wrapper, as a lookup field's Select does.
 */
export function nameControl(control: UIDLNode, label: string): UIDLNode {
  if (NAMEABLE_CONTROLS.has(control.type)) {
    const props = (control.props ?? {}) as Record<string, unknown>;
    if (props["aria-label"] || props.label) return control;
    return { ...control, props: { ...props, "aria-label": label } };
  }
  if (!control.children?.length) return control;
  let named = false;
  const children = control.children.map((child) => {
    if (named) return child;
    const result = nameControl(child, label);
    if (result !== child) named = true;
    return result;
  });
  return named ? { ...control, children } : control;
}

function controlColumn(id: string, control: UIDLNode): UIDLNode {
  return { id: `${id}-control`, type: "Column", props: { className: "uidl-form-control" }, children: [control] };
}

/**
 * One labelled row. A checkbox is the exception: it prints its own label to the right of the
 * box, so its row has the control column only.
 */
export function formRow(id: string, label: string, control: UIDLNode): UIDLNode {
  if (control.type === "Checkbox") {
    const labelled = { ...control, props: { ...control.props, label } };
    return { id, type: "Row", props: { className: "uidl-form-row uidl-form-row-check" }, children: [controlColumn(id, labelled)] };
  }
  return {
    id,
    type: "Row",
    props: { className: "uidl-form-row" },
    children: [
      { id: `${id}-label`, type: "Text", props: { value: label, className: "uidl-form-label" }, style: { fontSize: "text-sm" } },
      controlColumn(id, nameControl(control, label)),
    ],
  };
}

export function formErrorNode(id: string): UIDLNode {
  return {
    id,
    type: "Text",
    props: { value: { $bind: "state.formError" }, className: "uidl-alert", role: "alert" },
    visibility: { condition: { "!=": [{ path: "state.formError" }, { literal: "" }] } },
  };
}
