import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import type { RefObject } from "react";
import { flushSync } from "react-dom";

/*
 * The window of a long DataTable (ADR-0020): which of its rows to render, from where the rows
 * are on screen. Every row is as tall as the next, so a spacer row above and one below stand
 * for the rows that are not rendered, and an offset on screen gives the row at it.
 */

/** A table renders every row up to this many; above it, only the rows near the screen. */
export const ROW_WINDOW_ABOVE = 100;
/** The rows rendered before the table can measure itself: no layout yet, as in jsdom or while hidden. */
export const ROW_WINDOW_INITIAL = 40;
/** The rows rendered beyond each edge of the screen, and the step the edges of the window move by. */
export const ROW_WINDOW_STEP = 10;

export interface RowWindow {
  /** The first row rendered. */
  start: number;
  /** One past the last row rendered. */
  end: number;
  /** The distance from one row to the next in CSS pixels, as measured; 0 until it is. */
  pitch: number;
}

/**
 * The rows that meet the visible part of a table's body, and `ROW_WINDOW_STEP` more on each
 * side, both edges on a multiple of `ROW_WINDOW_STEP` so that the window moves every few rows
 * rather than every row. `top` and `bottom` are the offsets of the visible part from the top of
 * the body, in the unit of `pitch`. When no row is visible, the rows nearest the visible part:
 * the first rows of a table below it, the last rows of a table above it. Undefined when the
 * distance between rows is not known: the window then stays as it is.
 */
export function rowWindowFor(count: number, top: number, bottom: number, pitch: number): Omit<RowWindow, "pitch"> | undefined {
  if (!(pitch > 0) || Number.isNaN(top) || Number.isNaN(bottom)) return undefined;
  const first = Math.min(count, Math.max(0, Math.floor(top / pitch)));
  const last = Math.min(count, Math.max(first, Math.ceil(bottom / pitch)));
  return {
    start: Math.floor(Math.max(0, first - ROW_WINDOW_STEP) / ROW_WINDOW_STEP) * ROW_WINDOW_STEP,
    end: Math.min(count, Math.ceil((last + ROW_WINDOW_STEP) / ROW_WINDOW_STEP) * ROW_WINDOW_STEP),
  };
}

/**
 * The window for where a table's rows are now: the part of its body that both its scrolling
 * region and the viewport let through. A scrolling container further out only clips what this
 * lets through, so the window holds every row on screen and at worst a few more. The pitch is
 * the distance between the first two rows rendered, separator included.
 */
function measureRowWindow(region: HTMLElement, body: HTMLTableSectionElement, count: number): RowWindow | undefined {
  const rows = Array.from(body.rows).filter((row) => row.hasAttribute("data-row-id"));
  if (rows.length < 2) return undefined;
  const screenPitch = rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top;
  const bodyBox = body.getBoundingClientRect();
  const regionBox = region.getBoundingClientRect();
  const owner = region.ownerDocument;
  const viewportBottom = owner.defaultView?.innerHeight || owner.documentElement.clientHeight;
  const rowWindow = rowWindowFor(
    count,
    Math.max(regionBox.top, 0) - bodyBox.top,
    Math.min(regionBox.bottom, viewportBottom) - bodyBox.top,
    screenPitch,
  );
  if (!rowWindow) return undefined;
  // A transform on an ancestor scales every offset on screen alike, so the window above holds;
  // a spacer's height is in the table's own pixels, so the pitch it is sized by is taken back.
  const scale = body.offsetHeight > 0 ? bodyBox.height / body.offsetHeight : 1;
  return { ...rowWindow, pitch: Math.abs(scale - 1) < 0.01 ? screenPitch : screenPitch / scale };
}

const sameRowWindow = (a: RowWindow, b: RowWindow) =>
  a.start === b.start && a.end === b.end && Math.abs(a.pitch - b.pitch) < 0.01;

/** Where a scroll that moves a node can happen: every shadow root the node is in, then its document. */
function scrollRootsOf(node: Node): Node[] {
  const roots: Node[] = [];
  let root = node.getRootNode();
  while (root.nodeType === Node.DOCUMENT_FRAGMENT_NODE && (root as ShadowRoot).host) {
    roots.push(root);
    root = (root as ShadowRoot).host.getRootNode();
  }
  roots.push(root);
  return roots;
}

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Runs `callback` before the next frame is painted; returns what cancels it. */
function onNextFrame(callback: () => void): () => void {
  if (typeof requestAnimationFrame === "function") {
    const frame = requestAnimationFrame(callback);
    return () => cancelAnimationFrame(frame);
  }
  const timer = setTimeout(callback, 16);
  return () => clearTimeout(timer);
}

const INITIAL_ROW_WINDOW: RowWindow = { start: 0, end: ROW_WINDOW_INITIAL, pitch: 0 };

/**
 * The rows of a table to render, out of `count`. While `enabled`, the window follows the screen:
 * it is measured once the table is laid out, before it is painted, and again before the next
 * frame is painted after a scroll in the table's document or in a shadow root the table is in,
 * a resize of the window, or a change of size of the table's region or body. While not, every
 * row renders.
 */
export function useRowWindow(
  count: number,
  enabled: boolean,
  regionRef: RefObject<HTMLElement | null>,
  bodyRef: RefObject<HTMLTableSectionElement | null>,
): RowWindow {
  const [measured, setMeasured] = useState<RowWindow>(INITIAL_ROW_WINDOW);

  useIsomorphicLayoutEffect(() => {
    const region = regionRef.current;
    const body = bodyRef.current;
    if (!enabled || !region || !body) return;
    const measure = () => {
      const next = measureRowWindow(region, body, count);
      if (next) setMeasured((current) => (sameRowWindow(current, next) ? current : next));
    };
    let cancelFrame: (() => void) | undefined;
    const schedule = () => {
      cancelFrame ??= onNextFrame(() => {
        cancelFrame = undefined;
        // Rendered before this frame is painted, so that a fast scroll does not show a spacer
        // where the rows belong for a frame.
        flushSync(measure);
      });
    };
    measure();

    const listening = { capture: true, passive: true } as const;
    const roots = scrollRootsOf(region);
    const view = region.ownerDocument.defaultView;
    for (const root of roots) root.addEventListener("scroll", schedule, listening);
    view?.addEventListener("resize", schedule);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    observer?.observe(region);
    observer?.observe(body);
    return () => {
      cancelFrame?.();
      for (const root of roots) root.removeEventListener("scroll", schedule, listening);
      view?.removeEventListener("resize", schedule);
      observer?.disconnect();
    };
  }, [count, enabled, regionRef, bodyRef]);

  if (!enabled) return { start: 0, end: count, pitch: measured.pitch };
  const end = Math.min(measured.end, count);
  const start = Math.min(measured.start, end);
  // Rows taken away under the window: start again from the top until the next measure.
  if (start === end) return { start: 0, end: Math.min(count, ROW_WINDOW_INITIAL), pitch: measured.pitch };
  return { start, end, pitch: measured.pitch };
}

const subscribeToNothing = () => () => {};

/**
 * False on the server and while hydrating what it rendered, true otherwise: a table rendered to
 * HTML holds every row, as a page without script or a printout of it needs.
 */
export function useClientRender(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
}

/**
 * True while the page is printed, so that a windowed table renders every row on paper. The
 * table renders before `beforeprint` returns, which is when the browser lays the page out for
 * print. Listens on the window of the table's document, and only while `listen`.
 */
export function usePrinting(listen: boolean, regionRef: RefObject<HTMLElement | null>): boolean {
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    const view = regionRef.current?.ownerDocument.defaultView;
    if (!listen || !view) return;
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    view.addEventListener("beforeprint", before);
    view.addEventListener("afterprint", after);
    return () => {
      view.removeEventListener("beforeprint", before);
      view.removeEventListener("afterprint", after);
    };
  }, [listen, regionRef]);

  return listen && printing;
}
