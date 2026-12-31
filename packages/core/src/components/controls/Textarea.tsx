import { useId, type HTMLAttributes } from "react";
import { Field } from "./Field";
import { describedBy } from "./describedBy";
import { controlClass } from "./controlClass";

export interface TextareaProps extends HTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  value?: string;
  rows?: number;
  error?: string;
  help?: string;
  required?: boolean;
  readOnly?: boolean;
  disabled?: boolean;
  size?: "small" | "large";
  border?: boolean;
  placeholder?: string;
}

/** Controls/Text */
export function Textarea({
  label, value, rows = 4, error, help, required, children: _children, id,
  size = "large", border = true, ...props
}: TextareaProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <Field fieldId={fieldId} label={label} required={required} help={help} error={error}>
      <textarea
        id={fieldId}
        // Controlled even for a stored null, as in TextField.
        value={value ?? ""}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-required={required || undefined}
        {...props}
        aria-describedby={describedBy(fieldId, { help, error }, props["aria-describedby"])}
        className={controlClass(size, border, props.className)}
      />
    </Field>
  );
}
