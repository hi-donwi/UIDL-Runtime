import { useId, type ChangeEvent, type HTMLAttributes } from "react";
import { cn } from "../../utils/cn";
import { FieldText, RequiredMark } from "./Field";
import { describedBy } from "./describedBy";

export interface RadioOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface RadioGroupProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  label?: string;
  name?: string;
  value?: string;
  options?: RadioOption[];
  error?: string;
  help?: string;
  required?: boolean;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
}

export function RadioGroup({
  label, name, value, options = [], error, help, required, onChange, children: _children, ...props
}: RadioGroupProps) {
  const generatedId = useId();
  // Unnamed groups must not share a name, or choosing in one clears the other.
  const groupName = name ?? generatedId;
  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-invalid={error ? true : undefined}
      aria-required={required || undefined}
      {...props}
      aria-describedby={describedBy(generatedId, { help, error }, props["aria-describedby"])}
      className={cn("uidl-radio-group", props.className)}
    >
      {label && (
        <span className="uidl-field-label">
          {label}
          {required && <RequiredMark />}
        </span>
      )}
      <div>
        {options.map((option) => (
          <label key={option.value} className="uidl-check">
            <input
              type="radio"
              name={groupName}
              value={option.value}
              checked={value === option.value}
              disabled={option.disabled}
              onChange={onChange}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      <FieldText fieldId={generatedId} help={help} error={error} />
    </div>
  );
}
