/**
 * How a renderer given no theme reads a node's `style`. Class names mean the same with and
 * without a theme. A token reference needs the theme that names the token, as does a
 * `typography` token: a variable nothing defines would reset the widget's own colour, corners
 * or shadow. A border colour is the exception, because the stylesheet has a default for it.
 */
import type { StyleIntent } from "../types/theme";
import { isResponsiveValue, isTokenRef, resolveStyleClasses, tokenRefToCssVar } from "./engine";

/** Without a theme a background may be a raw CSS value, which becomes an arbitrary-value class. */
function asBackgroundClass(value: unknown): unknown {
  if (typeof value === "string") {
    return value.startsWith("bg-") || isTokenRef(value) ? value : `bg-[${value}]`;
  }
  if (isResponsiveValue(value)) {
    return Object.fromEntries(Object.entries(value).map(([breakpoint, each]) => [breakpoint, asBackgroundClass(each)]));
  }
  return value;
}

function baseValue(value: unknown): unknown {
  return isResponsiveValue(value) ? (value as Record<string, unknown>).base : value;
}

export function resolveClassName(style: Record<string, unknown> = {}): string {
  return resolveStyleClasses({ ...style, background: asBackgroundClass(style.background) } as StyleIntent);
}

export function resolveThemelessInlineStyle(style: Record<string, unknown> = {}): Record<string, string> {
  const result: Record<string, string> = {};

  const fontWeight = baseValue(style.fontWeight);
  if (fontWeight !== undefined && !isTokenRef(fontWeight)) result.fontWeight = String(fontWeight);

  const borderColor = baseValue(style.borderColor);
  const cssVar = isTokenRef(borderColor) ? tokenRefToCssVar(borderColor) : undefined;
  // With neither variable defined the line takes the text colour, as a border with no colour does.
  if (cssVar) result.borderColor = `${cssVar.slice(0, -1)}, var(--color-border, currentColor))`;

  return result;
}
