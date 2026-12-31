import type { ComponentEventDescriptor, ComponentPropDescriptor, ComponentPropType } from "../types";

export function prop(
  name: string,
  type: ComponentPropType,
  description?: string,
  options: Omit<ComponentPropDescriptor, "name" | "type" | "description"> = {},
): ComponentPropDescriptor {
  return { name, type, ...(description ? { description } : {}), ...options };
}

export function event(name: string, payload: ComponentEventDescriptor["payload"], description?: string): ComponentEventDescriptor {
  return { name, payload, ...(description ? { description } : {}) };
}

export const containerProps = [prop("className", "string"), prop("style", "object")];
export const textProps = [
  prop("value", "string", "Visible text content.", { bindable: true }),
  prop("heading", "enum", "Render as h1-h6 instead of a paragraph.", { values: ["1", "2", "3", "4", "5", "6"] }),
  prop("format", "enum", "Print a bound numeric/date value the way a list cell would.", {
    values: ["text", "currency", "number", "decimal", "integer", "date", "status", "check"],
  }),
  prop("locale", "string", "BCP 47 tag used when `format` is set."),
  prop("currency", "string", "ISO 4217 code used when `format` is `currency`."),
];
/** What every control with a label and a message under it takes. */
export const fieldTextProps = [
  prop("help", "string", "Supporting text under the control."),
  prop("required", "boolean", "Marks the field as required and says so to assistive technology."),
];
export const formControlProps = [
  ...fieldTextProps,
  prop("label", "string"),
  prop("aria-label", "string", "Accessible name, for a control whose visible label is a sibling node (TwoColumnForm rows)."),

  prop("value", "string", "Controlled field value.", { bindable: true }),
  prop("placeholder", "string"),
  prop("error", "string"),
  prop("size", "enum", "Meridian control density.", { values: ["small", "large"] }),
  prop("border", "boolean"),
  prop("disabled", "boolean"),
  prop("readOnly", "boolean"),
];
export const optionProps = [prop("options", "array", "Array of { value, label, disabled? } options.")];
export const closeEvent = event("onClose", "close", "Fires when the component requests dismissal.");
