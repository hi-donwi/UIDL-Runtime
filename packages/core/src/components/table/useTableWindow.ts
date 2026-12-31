import { useRef } from "react";
import { ROW_WINDOW_ABOVE, useClientRender, usePrinting, useRowWindow } from "../rowWindow";

/**
 * A long table renders the rows near the screen (ADR-0020), unless its document turns
 * windowing off. Wrapping cells make rows of different heights, so a table with a wrapping
 * column renders whole, and so does a table rendered to HTML on the server.
 */
export function useTableWindow(rowCount: number, allowed: boolean) {
  const regionRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const clientRender = useClientRender();
  const wanted = clientRender && allowed && rowCount > ROW_WINDOW_ABOVE;
  const printing = usePrinting(wanted, regionRef);
  const windowed = wanted && !printing;
  const rowWindow = useRowWindow(rowCount, windowed, regionRef, bodyRef);
  return { regionRef, bodyRef, windowed, rowWindow };
}
