import { RESPONSIVE_BREAKPOINTS, STYLE_INTENT_KEYS } from "./propertyDescriptors";
import {
  isPlainObject,
  isReservedKey,
  isSafeStyleString,
  pushError,
  type PropertyValidationError,
} from "./propertyGuards";
import { RESPONSIVE_STYLE_KEYS, responsiveScalarSchema } from "./responsiveSchema";

const STYLE_KEY_SET = new Set<string>(STYLE_INTENT_KEYS);
const BREAKPOINT_SET = new Set<string>(RESPONSIVE_BREAKPOINTS);
const RESPONSIVE_KEY_SET = new Set<string>(RESPONSIVE_STYLE_KEYS);

export function validateStyleScalar(
  key: string,
  val: unknown,
  at: string,
  errors: PropertyValidationError[],
): void {
  if (typeof val === "string") {
    if (!isSafeStyleString(val)) {
      pushError(errors, at, "UNSAFE_STYLE_VALUE", `Style value for "${key}" contains disallowed CSS syntax.`);
    }
    return;
  }
  if (typeof val === "number" && Number.isFinite(val)) {
    if (key === "opacity" && (val < 0 || val > 1)) {
      pushError(errors, at, "OUT_OF_RANGE", "Opacity must be between 0 and 1.");
    }
    return;
  }
  pushError(errors, at, "INVALID_STYLE_VALUE", `Style value for "${key}" must be a safe string or finite number.`);
}

function validateStyleEntry(key: string, val: unknown, at: string, errors: PropertyValidationError[]): void {
  if (isReservedKey(key) || !STYLE_KEY_SET.has(key)) {
    pushError(errors, at, "UNKNOWN_STYLE_KEY", `Style key "${key}" is not in the typed StyleIntent allowlist.`);
    return;
  }
  if (!isPlainObject(val)) {
    validateStyleScalar(key, val, at, errors);
    return;
  }
  if (key === "typography") {
    pushError(errors, at, "INVALID_STYLE_VALUE", "Typography token cannot be a responsive object.");
    return;
  }
  const entries = Object.entries(val);
  if (entries.length === 0) {
    pushError(errors, at, "EMPTY_RESPONSIVE_MAP", `Responsive map for "${key}" must not be empty.`);
    return;
  }
  for (const [bp, bpVal] of entries) {
    if (!BREAKPOINT_SET.has(bp)) {
      pushError(errors, `${at}.${bp}`, "INVALID_BREAKPOINT", `Unknown breakpoint "${bp}".`);
      continue;
    }
    validateStyleScalar(key, bpVal, `${at}.${bp}`, errors);
  }
}

export function validateStylePatch(value: unknown, maxEntries: number, errors: PropertyValidationError[]): void {
  if (!isPlainObject(value)) {
    pushError(errors, "style", "INVALID_TYPE", "Style patch must be a plain object.");
    return;
  }
  const entries = Object.entries(value);
  if (entries.length > maxEntries) {
    pushError(errors, "style", "MAX_ENTRIES_EXCEEDED", `Style patch exceeds maximum entries (${maxEntries}).`);
    return;
  }
  for (const [key, val] of entries) {
    validateStyleEntry(key, val, `style.${key}`, errors);
  }
}

function validateResponsiveField(key: string, map: unknown, errors: PropertyValidationError[]): void {
  const at = `responsive.${key}`;
  if (isReservedKey(key) || !RESPONSIVE_KEY_SET.has(key)) {
    pushError(errors, at, "UNKNOWN_STYLE_KEY", `Style key "${key}" cannot be set per breakpoint.`);
    return;
  }
  if (!isPlainObject(map)) {
    pushError(errors, at, "INVALID_TYPE", `Responsive "${key}" must map breakpoints to values.`);
    return;
  }
  const entries = Object.entries(map);
  if (entries.length === 0) {
    pushError(errors, at, "EMPTY_RESPONSIVE_MAP", `Responsive map for "${key}" must not be empty.`);
  }
  for (const [bp, value] of entries) {
    validateResponsiveValue(key, bp, value, errors);
  }
}

function validateResponsiveValue(key: string, bp: string, value: unknown, errors: PropertyValidationError[]): void {
  const at = `responsive.${key}.${bp}`;
  if (!BREAKPOINT_SET.has(bp)) {
    pushError(errors, at, "INVALID_BREAKPOINT", `Unknown breakpoint "${bp}".`);
  } else if (!responsiveScalarSchema(key).safeParse(value).success) {
    pushError(errors, at, "INVALID_STYLE_VALUE", `Value of "${key}" at "${bp}" has the wrong type.`);
  } else {
    validateStyleScalar(key, value, at, errors);
  }
}

export function validateResponsivePatch(value: unknown, maxEntries: number, errors: PropertyValidationError[]): void {
  if (!isPlainObject(value)) {
    pushError(errors, "responsive", "INVALID_TYPE", "Responsive patch must be a plain object.");
    return;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) {
    pushError(errors, "responsive", "EMPTY_RESPONSIVE_MAP", "Responsive patch must include at least one style key.");
    return;
  }
  if (entries.length > maxEntries) {
    pushError(errors, "responsive", "MAX_ENTRIES_EXCEEDED", `Responsive patch exceeds maximum entries (${maxEntries}).`);
    return;
  }
  for (const [key, map] of entries) {
    validateResponsiveField(key, map, errors);
  }
}
