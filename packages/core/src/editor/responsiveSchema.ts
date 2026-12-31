import { StyleIntentSchema } from "../schemas/theme";
import { isSafeStyleString } from "./propertyGuards";
import * as z from "zod";

/** `typography` names one token per node, so it has no responsive form. */
export const RESPONSIVE_STYLE_KEYS = Object.keys(StyleIntentSchema.shape).filter((key) => key !== "typography");

type StyleShape = Record<string, { unwrap(): { options: readonly z.ZodType[] } }>;

/** The scalar a style key takes at one breakpoint, read from `StyleIntentSchema`. */
export function responsiveScalarSchema(key: string): z.ZodType {
  const shape = StyleIntentSchema.shape as unknown as StyleShape;
  return shape[key].unwrap().options[0];
}

const isSafeValue = (key: string, value: unknown): boolean => {
  if (typeof value === "string") return isSafeStyleString(value);
  return key !== "opacity" || (typeof value === "number" && value >= 0 && value <= 1);
};

/**
 * `node.responsive`, field first and then breakpoint, as `normalizeNodeResponsive` reads it:
 * `{ padding: { base: "p-4", md: "p-6" } }`.
 */
export function createResponsiveSchema<B extends readonly [string, ...string[]]>(breakpoints: B) {
  const fields = RESPONSIVE_STYLE_KEYS.map((key) => {
    const value = responsiveScalarSchema(key).refine((each) => isSafeValue(key, each), {
      message: `Unsafe or out of range value for "${key}".`,
    });
    const byBreakpoint = z.partialRecord(z.enum(breakpoints), value)
      .refine((map) => Object.keys(map).length > 0, { message: "A style key needs at least one breakpoint." });
    return [key, byBreakpoint.optional()] as const;
  });
  return z.strictObject(Object.fromEntries(fields))
    .refine((value) => Object.keys(value).length > 0, {
      message: "Responsive properties must include at least one style key.",
    });
}
