import type { EditorCapabilities } from "./contract";
import {
  BINDING_SCOPE_PREFIXES,
  DEFAULT_MAX_EVENT_DEPTH,
  DEFAULT_MAX_EXPRESSION_DEPTH,
  DEFAULT_MAX_PROPERTY_ENTRIES,
  DEFAULT_REPEAT_MAX_ITEMS,
  VISIBILITY_BREAKPOINTS,
  getNodePropertyDescriptor,
  type NodePropertyGroup,
} from "./propertyDescriptors";
import {
  hasReservedPathSegment, hasSecretSegment, isPlainObject, isReservedKey,
  isUnsafeJsString, isValidAlias, pushError, validateActionSpec,
  validateAllowedKeys, validateBindingPath, validateConditionNode,
  type GuardContext, type PropertyValidationError,
} from "./propertyGuards";
import { validateResponsivePatch, validateStylePatch } from "./propertyStyleValidation";

export type { PropertyValidationError } from "./propertyGuards";

export interface PropertyValidationResult {
  readonly ok: boolean;
  readonly errors: readonly PropertyValidationError[];
}

export interface NodePropertyValidationOptions {
  readonly capabilities?: EditorCapabilities;
  readonly allowedBindingScopes?: readonly string[];
  readonly maxRepeatItems?: number;
  readonly maxDepth?: number;
  readonly maxEntries?: number;
}

const VISIBILITY_BP_SET = new Set<string>(VISIBILITY_BREAKPOINTS);
const REPEAT_KEY_SET = new Set(["dataSource", "itemName", "useIndex", "maxItems"]);
const VISIBILITY_KEY_SET = new Set(["condition", "breakpoints"]);
const EVENT_NAME_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*$/;

interface ResolvedOptions extends GuardContext {
  readonly maxEntries: number;
  readonly maxRepeatItems: number;
}

type GroupValidator = (value: unknown, opts: ResolvedOptions, errors: PropertyValidationError[]) => void;

function readBoundedObject(
  value: unknown,
  path: string,
  maxEntries: number,
  errors: PropertyValidationError[],
): [string, unknown][] | null {
  if (!isPlainObject(value)) {
    pushError(errors, path, "INVALID_TYPE", `${path} patch must be a plain object.`);
    return null;
  }
  const entries = Object.entries(value);
  if (entries.length > maxEntries) {
    pushError(errors, path, "MAX_ENTRIES_EXCEEDED", `${path} patch exceeds maximum entries (${maxEntries}).`);
    return null;
  }
  return entries;
}

function extractBindingPath(ref: unknown): string | null {
  if (typeof ref === "string") return ref;
  if (isPlainObject(ref) && Object.keys(ref).length === 1 && typeof ref.$bind === "string") return ref.$bind;
  return null;
}

function validateVisibilityBreakpoints(breakpoints: unknown, errors: PropertyValidationError[]): void {
  if (!Array.isArray(breakpoints)) {
    return pushError(errors, "visibility.breakpoints", "INVALID_TYPE", "Visibility breakpoints must be an array.");
  }
  breakpoints.forEach((bp, idx) => {
    if (typeof bp !== "string" || !VISIBILITY_BP_SET.has(bp)) {
      pushError(errors, `visibility.breakpoints[${idx}]`, "INVALID_BREAKPOINT", `Unknown visibility breakpoint "${String(bp)}".`);
    }
  });
}

function validateVisibilityPatch(value: unknown, opts: ResolvedOptions, errors: PropertyValidationError[]): void {
  if (!isPlainObject(value)) return pushError(errors, "visibility", "INVALID_TYPE", "Visibility patch must be a plain object.");
  validateAllowedKeys(value, VISIBILITY_KEY_SET, "visibility", errors);
  if (value.breakpoints !== undefined) validateVisibilityBreakpoints(value.breakpoints, errors);
  if (value.condition === undefined) return;
  if (typeof value.condition === "string") {
    if (isUnsafeJsString(value.condition) || value.condition.includes("`") || value.condition.includes(";")) {
      return pushError(errors, "visibility.condition", "UNSAFE_EXPRESSION", "Executable JavaScript is not permitted in visibility condition.");
    }
    validateBindingPath(value.condition, "visibility.condition", opts.allowedScopes, errors);
    return;
  }
  validateConditionNode(value.condition, "visibility.condition", 0, opts, errors);
}

function validateBindingsPatch(value: unknown, opts: ResolvedOptions, errors: PropertyValidationError[]): void {
  const entries = readBoundedObject(value, "bindings", opts.maxEntries, errors);
  if (!entries) return;
  for (const [propKey, ref] of entries) {
    if (isReservedKey(propKey)) {
      pushError(errors, `bindings.${propKey}`, "RESERVED_KEY", `Binding key "${propKey}" is reserved.`);
      continue;
    }
    const rawPath = extractBindingPath(ref);
    if (rawPath === null) {
      pushError(errors, `bindings.${propKey}`, "INVALID_BINDING_REF", "Binding must be a path string or strict { $bind } object.");
      continue;
    }
    validateBindingPath(rawPath, `bindings.${propKey}`, opts.allowedScopes, errors);
  }
}

function validateEventsPatch(value: unknown, opts: ResolvedOptions, errors: PropertyValidationError[]): void {
  const entries = readBoundedObject(value, "events", opts.maxEntries, errors);
  if (!entries) return;
  const eventCtx: GuardContext = { ...opts, maxDepth: Math.min(opts.maxDepth, DEFAULT_MAX_EVENT_DEPTH) };
  for (const [eventName, spec] of entries) {
    if (isReservedKey(eventName) || !EVENT_NAME_PATTERN.test(eventName)) {
      pushError(errors, `events.${eventName}`, "INVALID_EVENT_NAME", `Event name "${eventName}" is not valid.`);
      continue;
    }
    validateActionSpec(spec, `events.${eventName}`, 0, eventCtx, errors);
  }
}

function validateRepeatSource(source: unknown, opts: ResolvedOptions, errors: PropertyValidationError[]): void {
  if (Array.isArray(source)) {
    if (source.length > opts.maxRepeatItems) {
      pushError(errors, "repeat.dataSource", "MAX_ITEMS_EXCEEDED", `Repeat array exceeds maxItems (${opts.maxRepeatItems}).`);
    }
    return;
  }
  if (typeof source === "string") {
    const trimmed = source.trim();
    if (trimmed.length === 0 || isUnsafeJsString(trimmed)) {
      return pushError(errors, "repeat.dataSource", "INVALID_DATA_SOURCE", "Repeat dataSource must be a non-empty valid source name or path.");
    }
    if (hasReservedPathSegment(trimmed)) pushError(errors, "repeat.dataSource", "RESERVED_KEY", "Repeat dataSource contains a reserved segment.");
    if (hasSecretSegment(trimmed)) pushError(errors, "repeat.dataSource", "SECRET_BINDING_PATH", "Repeat dataSource references a restricted secret segment.");
    return;
  }
  const bindPath = extractBindingPath(source);
  if (bindPath !== null && isPlainObject(source)) return validateBindingPath(bindPath, "repeat.dataSource.$bind", opts.allowedScopes, errors);
  pushError(errors, "repeat.dataSource", "INVALID_DATA_SOURCE", "Repeat dataSource must be a source string, array, or strict { $bind } object.");
}

function validateRepeatPatch(value: unknown, opts: ResolvedOptions, errors: PropertyValidationError[]): void {
  if (!isPlainObject(value)) return pushError(errors, "repeat", "INVALID_TYPE", "Repeat patch must be a plain object.");
  validateAllowedKeys(value, REPEAT_KEY_SET, "repeat", errors);
  validateRepeatSource(value.dataSource, opts, errors);
  if (value.itemName !== undefined && (typeof value.itemName !== "string" || !isValidAlias(value.itemName))) {
    pushError(errors, "repeat.itemName", "INVALID_ALIAS", "Repeat itemName must be a valid non-reserved identifier.");
  }
  if (value.useIndex !== undefined && typeof value.useIndex !== "boolean") {
    pushError(errors, "repeat.useIndex", "INVALID_TYPE", "Repeat useIndex must be a boolean.");
  }
  const max = value.maxItems;
  if (max !== undefined && (typeof max !== "number" || !Number.isInteger(max) || max < 1 || max > opts.maxRepeatItems)) {
    pushError(errors, "repeat.maxItems", "OUT_OF_RANGE", `Repeat maxItems must be an integer between 1 and ${opts.maxRepeatItems}.`);
  }
}

const GROUP_VALIDATORS: Record<NodePropertyGroup, GroupValidator> = {
  style: (value, opts, errors) => validateStylePatch(value, opts.maxEntries, errors),
  responsive: (value, opts, errors) => validateResponsivePatch(value, opts.maxEntries, errors),
  visibility: validateVisibilityPatch,
  bindings: validateBindingsPatch,
  events: validateEventsPatch,
  repeat: validateRepeatPatch,
};

/** Validates a node property group patch fail-closed against the shared descriptor contract. */
export function validateNodePropertyPatch(
  key: string,
  value: unknown,
  options?: NodePropertyValidationOptions,
): PropertyValidationResult {
  const descriptor = getNodePropertyDescriptor(key);
  if (!descriptor) {
    return { ok: false, errors: [{ path: key, code: "UNKNOWN_PROPERTY", message: `Unknown node property group "${key}".` }] };
  }
  if (value === undefined) return { ok: true, errors: [] };
  const opts: ResolvedOptions = {
    capabilities: options?.capabilities,
    allowedScopes: new Set(options?.allowedBindingScopes ?? BINDING_SCOPE_PREFIXES),
    maxDepth: options?.maxDepth ?? DEFAULT_MAX_EXPRESSION_DEPTH,
    maxEntries: options?.maxEntries ?? DEFAULT_MAX_PROPERTY_ENTRIES,
    maxRepeatItems: options?.maxRepeatItems ?? DEFAULT_REPEAT_MAX_ITEMS,
  };
  const errors: PropertyValidationError[] = [];
  GROUP_VALIDATORS[descriptor.key](value, opts, errors);
  return { ok: errors.length === 0, errors };
}
