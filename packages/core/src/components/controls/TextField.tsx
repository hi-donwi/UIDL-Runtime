import { useId, type HTMLAttributes } from "react";
import { Field } from "./Field";
import { describedBy } from "./describedBy";
import { controlClass } from "./controlClass";

export type TextInputType = "text" | "search" | "email" | "tel" | "url" | "number" | "date";

export interface TextFieldProps extends HTMLAttributes<HTMLInputElement> {
  label?: string;
  value?: string;
  error?: string;
  /** Supporting text under the control. */
  help?: string;
  required?: boolean;
  /** The kind of value, for the keyboard and picker it brings. */
  valueType?: TextInputType;
  /** Meridian's Base sizes: `small` is the compact form-row size. */
  size?: "small" | "large";
  /** `false` draws only the baseline instead of a box. */
  border?: boolean;
  placeholder?: string;
  readOnly?: boolean;
  disabled?: boolean;
  /** Mask the value as it is typed, for a password. Flutter's `TextField` reads the same prop. */
  obscureText?: boolean;
}

/** A date input shows nothing for a value it cannot read, so such a value stays in a text box. */
function inputTypeOf(valueType: TextInputType, value: unknown): TextInputType {
  if (valueType !== "date") return valueType;
  return !value || /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? "date" : "text";
}

/** Controls/{Base,Data} */
export function TextField({
  label, value, error, help, required, valueType = "text", children: _children, id,
  size = "large", border = true, obscureText = false, ...props
}: TextFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <Field fieldId={fieldId} label={label} required={required} help={help} error={error}>
      <input
        id={fieldId}
        type={obscureText ? "password" : inputTypeOf(valueType, value)}
        spellCheck={false}
        // A bound field whose stored value is null must still render as a controlled input:
        // React drops to uncontrolled and warns, and the field silently stops tracking state.
        value={value ?? ""}
        aria-invalid={error ? true : undefined}
        aria-required={required || undefined}
        {...props}
        aria-describedby={describedBy(fieldId, { help, error }, props["aria-describedby"])}
        className={controlClass(size, border, props.className)}
      />
    </Field>
  );
}
