import type { ReactNode } from "react";
import { Icon } from "../icons";
import type { FieldMessages } from "./describedBy";

export function RequiredMark() {
  return <span className="uidl-required" aria-hidden="true">*</span>;
}

/** Help and error text under a control. An icon and the words say "error", not colour alone. */
export function FieldText({ fieldId, help, error }: FieldMessages & { fieldId: string }) {
  return (
    <>
      {help && <span id={`${fieldId}-help`} className="uidl-field-help">{help}</span>}
      {error && (
        <span id={`${fieldId}-error`} className="uidl-field-error">
          <Icon name="exclamation-circle" />
          {error}
        </span>
      )}
    </>
  );
}

interface FieldProps extends FieldMessages {
  fieldId: string;
  label?: string;
  required?: boolean;
  children: ReactNode;
}

/** Label above, control, then its help and error text. */
export function Field({ fieldId, label, required, help, error, children }: FieldProps) {
  return (
    <div className="uidl-field">
      {label && (
        <label htmlFor={fieldId} className="uidl-field-label">
          {label}
          {required && <RequiredMark />}
        </label>
      )}
      {children}
      <FieldText fieldId={fieldId} help={help} error={error} />
    </div>
  );
}
