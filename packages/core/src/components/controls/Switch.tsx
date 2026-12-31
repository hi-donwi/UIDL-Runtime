import type { ChangeEvent, HTMLAttributes, MouseEvent } from "react";
import { cn } from "../../utils/cn";

export interface SwitchProps extends Omit<HTMLAttributes<HTMLButtonElement>, "onChange"> {
  checked?: boolean;
  disabled?: boolean;
  onChange?: (event: ChangeEvent<HTMLButtonElement>) => void;
}

/** A button with the switch role, so that a click, Space and Enter all turn it. */
export function Switch({ checked, onChange, children: _children, ...props }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked ?? false}
      {...props}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        props.onClick?.(event);
        onChange?.(event as unknown as ChangeEvent<HTMLButtonElement>);
      }}
      className={cn(
        "uidl-switch relative h-5 w-9 rounded-full bg-gray-500 transition-colors dark:bg-gray-700",
        checked && "bg-blue-600 dark:bg-blue-600",
        props.className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-px left-px h-4 w-4 rounded-full bg-white shadow-button transition-transform",
          checked && "translate-x-4",
        )}
      />
    </button>
  );
}
