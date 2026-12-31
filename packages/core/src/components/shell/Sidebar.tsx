import { useId, useRef, useState, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { useRuntimeMessages } from "../../i18n/runtimeMessagesContext";
import { cn } from "../../utils/cn";
import { Icon } from "../icons";
import { useCurrentEntryInView } from "./useCurrentEntryInView";

export interface SidebarProps extends HTMLAttributes<HTMLElement> {
  children?: ReactNode;
  /** On a narrow screen, show a bar with a menu button and keep the entries closed until asked. */
  collapsible?: boolean;
  /** The name of the menu button and of the navigation it opens. */
  menuLabel?: string;
  /** The name shown beside the menu button on a narrow screen. */
  brand?: string;
}

const SIDEBAR_CLASS = "uidl-sidebar w-sidebar flex h-full flex-col bg-gray-25 py-2 dark:bg-gray-900";

/** Below `md` a bar with a menu button; choosing an entry or Escape closes the menu again. */
function CollapsibleSidebar({ children, menuLabel, brand, sidebarRef, ...props }: Omit<SidebarProps, "collapsible"> & { sidebarRef: RefObject<HTMLElement | null> }) {
  const messages = useRuntimeMessages();
  const bodyId = useId();
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const label = menuLabel ?? messages.menu;
  const closeOnChoice = (event: MouseEvent) => {
    if ((event.target as Element).closest("button, a")) setOpen(false);
  };
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !open) return;
    setOpen(false);
    toggleRef.current?.focus();
  };
  return (
    <aside
      {...props}
      ref={sidebarRef}
      data-open={open ? "" : undefined}
      onKeyDown={closeOnEscape}
      className={cn(SIDEBAR_CLASS, "uidl-sidebar-collapsible", props.className)}
    >
      <div className="uidl-sidebar-bar">
        <span className="uidl-sidebar-brand">{brand}</span>
        <button
          ref={toggleRef}
          type="button"
          className="uidl-btn uidl-btn-secondary uidl-sidebar-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen(!open)}
        >
          <Icon name="menu" />
          {label}
        </button>
      </div>
      <nav id={bodyId} aria-label={label} className="uidl-sidebar-body" onClick={closeOnChoice}>
        {children}
      </nav>
    </aside>
  );
}

/** Sidebar — 14rem wide, gray-25, 0.5rem vertical inset. */
export function Sidebar({ collapsible, menuLabel, brand, children, ...props }: SidebarProps) {
  const sidebarRef = useRef<HTMLElement>(null);
  useCurrentEntryInView(sidebarRef);
  if (collapsible) {
    return <CollapsibleSidebar {...props} menuLabel={menuLabel} brand={brand} sidebarRef={sidebarRef}>{children}</CollapsibleSidebar>;
  }
  return (
    <aside {...props} ref={sidebarRef} className={cn(SIDEBAR_CLASS, props.className)}>
      {children}
    </aside>
  );
}
