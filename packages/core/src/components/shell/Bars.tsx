import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "../../utils/cn";

export interface NavbarProps extends HTMLAttributes<HTMLElement> {
  children?: ReactNode;
}

/**
 * PageHeader — a page header at least 4rem (`h-row-largest`) tall:
 * `px-4`, title and left slot on the start edge with `gap-4`, actions on the end edge with
 * `gap-2`, one hairline rule underneath. What does not fit wraps to a second line.
 */
export function Navbar({ children, ...props }: NavbarProps) {
  return (
    <nav
      {...props}
      className={cn(
        "min-h-row-largest flex flex-shrink-0 flex-wrap items-center justify-between gap-4 border-b border-gray-200 px-4 py-2 dark:border-gray-800 dark:bg-gray-875",
        props.className,
      )}
    >
      {children}
    </nav>
  );
}

export interface ToolbarProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
}

export function Toolbar({ children, ...props }: ToolbarProps) {
  return (
    <div {...props} role="toolbar" className={cn("flex flex-wrap items-center gap-2", props.className)}>
      {children}
    </div>
  );
}
