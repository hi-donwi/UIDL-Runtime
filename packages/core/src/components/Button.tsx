import type { ButtonHTMLAttributes } from "react";
import { cn } from "../utils/cn";
import { Icon } from "./icons";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label?: string;
  /** Meridian's `type` prop, renamed to avoid colliding with the DOM `type` attribute. */
  variant?: ButtonVariant;
  /** Icon-only buttons get narrower padding. */
  icon?: boolean;
  /** Name of an outline icon (see `ICON_NAMES`) drawn beside the label. */
  iconName?: string;
  /** Which side of the label the icon sits on. */
  iconPosition?: "start" | "end";
  /** `false` drops the fill and border for a bare text button. */
  background?: boolean;
  /** Drop horizontal padding entirely. */
  padding?: boolean;
  /** An action is running: shows a spinner and takes no second click. */
  loading?: boolean;
}

/** Button */
export function Button({
  label, children, variant = "secondary", icon = false, iconName, iconPosition = "start",
  background = true, padding = true, loading = false, ...props
}: ButtonProps) {
  const mark = (position: "start" | "end") =>
    iconName && iconPosition === position && !loading && <Icon name={iconName} className="h-4 w-4 flex-shrink-0" />;
  return (
    <button
      type={props.type ?? "button"}
      {...props}
      disabled={props.disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "uidl-btn",
        `uidl-btn-${variant}`,
        variant === "primary" && background && "bg-black text-white dark:bg-gray-300 dark:text-black",
        !background && "uidl-btn-ghost",
        icon && "uidl-btn-icon",
        !padding && "uidl-btn-bare",
        props.className,
      )}
    >
      {loading && <span className="uidl-spinner" aria-hidden="true" />}
      {mark("start")}
      {label ?? children}
      {mark("end")}
    </button>
  );
}
