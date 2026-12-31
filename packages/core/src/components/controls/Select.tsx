import { useId, type HTMLAttributes } from "react";
import { Field } from "./Field";
import { describedBy } from "./describedBy";
import { controlClass } from "./controlClass";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends HTMLAttributes<HTMLSelectElement> {
  label?: string;
  value?: string;
  placeholder?: string;
  options?: SelectOption[];
  error?: string;
  help?: string;
  required?: boolean;
  disabled?: boolean;
  size?: "small" | "large";
  border?: boolean;
  /** Key holding an option's stored value. A lookup binds rows keyed by the target's own id. */
  optionValueKey?: string;
  /** Key holding an option's visible text. */
  optionLabelKey?: string;
}

/**
 * A lookup binds rows straight from a query, and those carry the target's own keys
 * (`id`/`name`), not `value`/`label`. Without a mapping every such option rendered with an
 * undefined value and no text.
 */
function optionNodes(options: SelectOption[], valueKey: string, labelKey: string) {
  return options.map((option, index) => {
    const raw = option as unknown as Record<string, unknown>;
    const value = String(raw[valueKey] ?? raw.value ?? "");
    return (
      <option key={`${value}-${index}`} value={value} disabled={option.disabled}>
        {String(raw[labelKey] ?? raw.label ?? value)}
      </option>
    );
  });
}

/** Controls/Select */
export function Select({
  optionValueKey = "value", optionLabelKey = "label", label, value, placeholder, options = [],
  error, help, required, children: _children, id, size = "large", border = true, ...props
}: SelectProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <Field fieldId={fieldId} label={label} required={required} help={help} error={error}>
      <select
        id={fieldId}
        value={value ?? ""}
        aria-invalid={error ? true : undefined}
        aria-required={required || undefined}
        {...props}
        aria-describedby={describedBy(fieldId, { help, error }, props["aria-describedby"])}
        className={controlClass(size, border, props.className)}
      >
        {placeholder && <option value="" disabled>{placeholder}</option>}
        {optionNodes(options, optionValueKey, optionLabelKey)}
      </select>
    </Field>
  );
}
