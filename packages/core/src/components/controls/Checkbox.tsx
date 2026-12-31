import { useId, type HTMLAttributes } from "react";
import { cn } from "../../utils/cn";
import { FieldText, RequiredMark } from "./Field";
import { describedBy } from "./describedBy";

export interface CheckboxProps extends HTMLAttributes<HTMLInputElement> {
  label?: string;
  checked?: boolean;
  error?: string;
  help?: string;
  required?: boolean;
  disabled?: boolean;
}

/** A native box with its label to the right, however many lines the label takes. */
export function Checkbox({ label, checked, error, help, required, children: _children, id, ...props }: CheckboxProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <div className="uidl-check-field">
      <label className="uidl-check">
        <input
          id={fieldId}
          type="checkbox"
          checked={checked}
          aria-invalid={error ? true : undefined}
          aria-required={required || undefined}
          {...props}
          aria-describedby={describedBy(fieldId, { help, error }, props["aria-describedby"])}
          className={cn(props.className)}
        />
        {label && (
          <span>
            {label}
            {required && <RequiredMark />}
          </span>
        )}
      </label>
      <FieldText fieldId={fieldId} help={help} error={error} />
    </div>
  );
}
