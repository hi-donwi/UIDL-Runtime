import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "../utils/cn";
import { Icon } from "./icons";

export type BadgeColor = "gray" | "orange" | "green" | "red" | "yellow" | "blue" | "indigo" | "pink" | "purple" | "teal";

/*
 * Meridian's status colors, one step darker than its own text so that each pair keeps 4.5:1.
 * Written out per color, because a class assembled at runtime is invisible to Tailwind.
 */
const BADGE_COLOR_CLASSES: Record<BadgeColor, string> = {
  gray: "bg-gray-200 dark:bg-gray-800 text-gray-800 dark:text-gray-100",
  orange: "bg-orange-200 dark:bg-orange-800 text-orange-800 dark:text-orange-100",
  green: "bg-green-200 dark:bg-green-800 text-green-900 dark:text-green-100",
  red: "bg-red-200 dark:bg-red-800 text-red-800 dark:text-red-100",
  yellow: "bg-yellow-200 dark:bg-yellow-800 text-yellow-900 dark:text-yellow-100",
  blue: "bg-blue-200 dark:bg-blue-800 text-blue-800 dark:text-blue-100",
  indigo: "bg-indigo-200 dark:bg-indigo-800 text-indigo-800 dark:text-indigo-100",
  pink: "bg-pink-200 dark:bg-pink-800 text-pink-800 dark:text-pink-100",
  purple: "bg-purple-200 dark:bg-purple-800 text-purple-800 dark:text-purple-100",
  teal: "bg-teal-200 dark:bg-teal-800 text-teal-800 dark:text-teal-100",
};

function badgeColorClass(color?: string): string {
  return BADGE_COLOR_CLASSES[color as BadgeColor] ?? BADGE_COLOR_CLASSES.gray;
}

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  children?: ReactNode;
  /** One of Meridian's status colors. Anything else falls back to gray. */
  color?: string;
  variant?: "badge" | "pill";
  label?: string;
  iconName?: string;
}

/** {Badge,StatusPill} */
export function Badge({ children, color = "gray", variant = "badge", label, iconName, ...props }: BadgeProps) {
  return (
    <span
      {...props}
      className={cn(
        "uidl-badge",
        variant === "pill" ? "pill truncate font-medium select-none" : "truncate rounded-md px-2 py-1 select-none",
        iconName ? "inline-flex items-center gap-1" : "inline-block",
        badgeColorClass(color),
        props.className,
      )}
    >
      {iconName && <Icon name={iconName} className="h-3.5 w-3.5 flex-shrink-0" strokeWidth={2} />}
      {label ?? children}
    </span>
  );
}
