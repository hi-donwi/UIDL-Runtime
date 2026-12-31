import { useEffect, useRef, type RefObject } from "react";

/**
 * Scrolls a sidebar that is longer than the window to its current entry, once per entry, so a
 * reader who scrolls the menu keeps the place. It sets `scrollTop`, which a sidebar that fits
 * ignores, and never calls `scrollIntoView`, which would move the page too.
 */
export function useCurrentEntryInView(sidebarRef: RefObject<HTMLElement | null>): void {
  const shownRef = useRef<Element | null>(null);
  useEffect(() => {
    const sidebar = sidebarRef.current!;
    const entry = sidebar.querySelector('[aria-current="page"]');
    if (entry === shownRef.current) return;
    shownRef.current = entry;
    if (!entry) return;
    const view = sidebar.getBoundingClientRect();
    const box = entry.getBoundingClientRect();
    const foot = view.bottom - (parseFloat(getComputedStyle(sidebar).scrollPaddingBottom) || 0);
    if (box.top < view.top || box.bottom > foot) sidebar.scrollTop += (box.top + box.bottom - view.top - foot) / 2;
  });
}
