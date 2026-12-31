import { useEffect, useRef, useState, type RefObject } from "react";

/* Behaviour shared by the overlays: Drawer, Panel, Popover and Dialog. */

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/**
 * Open overlays, most recently opened last. Escape closes only the top-most one, so several
 * overlays (e.g. a Dialog and a Drawer) can be open at once and one Escape closes just the
 * top one instead of all of them.
 */
const openOverlays: Array<{ close: () => void }> = [];

/**
 * Shared overlay behavior for Drawer/Panel: while `open`, moves focus into the container,
 * closes on Escape, traps Tab/Shift+Tab inside the container, and restores focus to the
 * previously-focused element when the overlay closes. Escape closes only the top-most open
 * overlay (see `openOverlays`); the Tab trap is per-overlay and only acts when focus is
 * actually inside its own container, so it doesn't interfere with overlays below.
 */
export function useOverlayBehavior(
  open: boolean | undefined,
  onClose: (() => void) | undefined,
  containerRef: RefObject<HTMLDivElement | null>,
) {
  // Keep the latest onClose without re-running the effect — re-running would pop and re-push
  // this overlay's stack entry, silently re-ordering it above overlays that opened later.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;

    const container = containerRef.current;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const entry = { close: () => closeRef.current?.() };
    openOverlays.push(entry);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Only the top-most open overlay closes on Escape.
        if (openOverlays[openOverlays.length - 1] === entry) {
          entry.close();
        }
        return;
      }
      if (e.key !== "Tab" || !container) return;

      const focusables = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (e.shiftKey && (active === first || active === container)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || active === container)) {
        e.preventDefault();
        first.focus();
      }
    };

    // Move focus into the overlay so keyboard interaction starts inside it (the container is
    // tabIndex={-1}, so this is programmatic focus — it doesn't add a tab stop).
    container?.focus();
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      const index = openOverlays.indexOf(entry);
      if (index >= 0) openOverlays.splice(index, 1);
      previouslyFocused?.focus();
    };
  }, [open, containerRef]);
}

/*
 * Motion tokens (per the workspace motion-design skill): entrance 300ms / exit 200ms (exits
 * shorter than entrances), ease-out, transform+opacity only — nothing layout-affecting is
 * animated. prefers-reduced-motion short-circuits useOverlayPresence (instant show/hide), so
 * these classes never matter for reduced-motion users.
 */
const OVERLAY_EXIT_MS = 200;

/** Motion classes per phase — the exit transition is deliberately shorter than the entrance. */
export function overlayMotionClasses(closing: boolean): { surface: string; fade: string } {
  const duration = closing ? "duration-200" : "duration-300";
  return {
    surface: `transition-transform ${duration} ease-out`,
    fade: `transition-opacity ${duration} ease-out`,
  };
}

/*
 * requestAnimationFrame is not universally available (e.g. jsdom without pretendToBeVisual,
 * which is what the vitest suite runs on) — fall back to a 16ms timer so the double-frame
 * sequencing in useOverlayPresence still works there. Real browsers use rAF.
 */
const nextFrame =
  typeof requestAnimationFrame === "function"
    ? requestAnimationFrame
    : (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), 16);
const cancelFrame =
  typeof cancelAnimationFrame === "function"
    ? cancelAnimationFrame
    : (id: number) => window.clearTimeout(id);

/**
 * Keeps an overlay mounted through its exit transition: mounts instantly when `open` flips
 * true (start state, then flips to the end state after a double rAF so the browser paints
 * the off-screen state first), and when `open` flips false it stays mounted for
 * `OVERLAY_EXIT_MS` (start state re-applied, CSS transition plays) before unmounting.
 * `closing` tells the renderer which state to apply. Interruptible: re-opening mid-exit
 * cancels the pending unmount timer. Skips the animation entirely under
 * `prefers-reduced-motion` (instant show/hide).
 */
export function useOverlayPresence(open: boolean | undefined): { mounted: boolean; closing: boolean; entered: boolean } {
  const [mounted, setMounted] = useState(false);
  const [closing, setClosing] = useState(false);
  const [entered, setEntered] = useState(false);
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      if (!open) return;
    }

    /* eslint-disable react-hooks/set-state-in-effect -- presence gating is the documented
     * modal-enter/exit pattern (react.dev/learn/you-might-not-need-an-effect, "Example:
     * controlling a modal" does the same synchronous state flip to stay mounted through the
     * exit transition). These flips synchronize React with DOM mount/unmount timing for the
     * CSS transitions — they are not derived data that could be computed during render. */
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

    if (open) {
      setMounted(true);
      setClosing(false);
      if (reduced) {
        setEntered(true);
        return;
      }
      // Entering: render the start state first, then flip to the end state after the next
      // animation frame so the CSS transition runs cleanly.
      setEntered(false);
      const raf = nextFrame(() => {
        setEntered(true);
      });
      return () => {
        cancelFrame(raf);
      };
    }

    // Closing: re-apply the start state, keep mounted until the exit transition finishes.
    setEntered(false);
    setClosing(true);
    if (reduced) {
      setMounted(false);
      setClosing(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, OVERLAY_EXIT_MS);
    return () => window.clearTimeout(timer);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [open]);

  return { mounted, closing, entered };
}
