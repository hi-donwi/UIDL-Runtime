import { hasOwn } from "../utils/hasOwn";
import { isCommandAllowed, type EditorCapabilities } from "./contract";

export interface PropertyValidationError {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export interface GuardContext {
  readonly capabilities?: EditorCapabilities;
  readonly allowedScopes: ReadonlySet<string>;
  readonly maxDepth: number;
}

const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype", "eval", "Function", "arguments", "this"]);
const TOKEN_REF_PATTERN = /^\{[a-zA-Z0-9._-]+\}$/;
const UNSAFE_CSS_PATTERN =
  /(expression\s*\(|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|url\s*\(|@import|<\s*script|;|\{|\}|behavior\s*:|-moz-binding)/i;
const UNSAFE_URL_PATTERN = /^\s*(javascript|vbscript|data\s*:\s*text\/html)\s*:/i;
const UNSAFE_JS_PATTERN =
  /(\beval\s*\(|\bFunction\s*\(|\bnew\s+Function\b|\bimport\s*\(|\brequire\s*\(|\bglobalThis\b|\bwindow\.|\bdocument\.|\bprocess\.|\bconstructor\b|__proto__|prototype|<\s*script\b|javascript\s*:|=>)/i;
const SECRET_SEGMENT_PATTERN =
  /(^|[_.-])(password|passwd|secret|token|api_?key|private_?key|authorization|bearer|credential|ssn|cookie)s?([_.-]|$)/i;
const BINDING_PATH_PATTERN = /^([a-z][a-zA-Z0-9]*)\.([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)$/;
const ALIAS_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ALLOWED_ACTION_KEYS = new Set([
  "setState", "navigate", "api", "mutate", "command", "download",
  "query", "showSnackbar", "showDialog", "validate", "sequence", "if",
]);
const ACTION_PATH_FIELDS = ["path", "resultPath", "errorPath", "statusPath", "fieldErrorsPath"] as const;
const NESTED_ACTION_FIELDS = ["onSuccess", "onError", "then", "else"] as const;

export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
export const isReservedKey = (key: string): boolean => RESERVED_KEYS.has(key);
export const isValidAlias = (alias: string): boolean => ALIAS_PATTERN.test(alias) && !RESERVED_KEYS.has(alias);
export const hasSecretSegment = (path: string): boolean => SECRET_SEGMENT_PATTERN.test(path) || SECRET_SEGMENT_PATTERN.test(path.replace(/([a-z0-9])([A-Z])/g, "$1_$2"));
export const isSafeUrl = (value: string): boolean => !UNSAFE_URL_PATTERN.test(value);
export const isUnsafeJsString = (value: string): boolean => UNSAFE_JS_PATTERN.test(value);
export const hasReservedPathSegment = (path: string): boolean => path.split(".").some((s) => RESERVED_KEYS.has(s));

export function isSafeStyleString(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && (TOKEN_REF_PATTERN.test(trimmed) || !UNSAFE_CSS_PATTERN.test(trimmed));
}

export function pushError(errors: PropertyValidationError[], path: string, code: string, message: string): void {
  errors.push({ path, code, message });
}

export function validateAllowedKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  prefix: string,
  errors: PropertyValidationError[],
): void {
  for (const key of Object.keys(obj)) {
    if (isReservedKey(key) || !allowed.has(key)) {
      pushError(errors, `${prefix}.${key}`, "UNKNOWN_KEY", `Key "${key}" is not allowed in ${prefix}.`);
    }
  }
}

export function validateBindingPath(
  bindingPath: string,
  at: string,
  allowedScopes: ReadonlySet<string>,
  errors: PropertyValidationError[],
): void {
  const match = BINDING_PATH_PATTERN.exec(bindingPath);
  if (!match) {
    pushError(errors, at, "INVALID_BINDING_PATH", `Invalid binding path "${bindingPath}".`);
    return;
  }
  if (!allowedScopes.has(match[1])) {
    pushError(errors, at, "DISALLOWED_BINDING_SCOPE", `Binding scope "${match[1]}" is not allowed.`);
  }
  if (hasReservedPathSegment(bindingPath)) {
    pushError(errors, at, "RESERVED_KEY", `Binding path "${bindingPath}" contains a reserved segment.`);
  }
  if (hasSecretSegment(bindingPath)) {
    pushError(errors, at, "SECRET_BINDING_PATH", `Binding path "${bindingPath}" references a restricted secret segment.`);
  }
}

export function validateConditionNode(
  value: unknown,
  at: string,
  depth: number,
  ctx: GuardContext,
  errors: PropertyValidationError[],
): void {
  if (depth > ctx.maxDepth) return pushError(errors, at, "MAX_DEPTH_EXCEEDED", `Condition depth exceeds maximum (${ctx.maxDepth}).`);
  if (typeof value === "boolean" || typeof value === "number" || value === null || value === undefined) return;
  if (typeof value === "string") {
    if (isUnsafeJsString(value) || value.includes("`") || value.includes(";")) {
      pushError(errors, at, "UNSAFE_EXPRESSION", "Executable JavaScript is not permitted in visibility conditions.");
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => validateConditionNode(item, `${at}[${idx}]`, depth + 1, ctx, errors));
    return;
  }
  if (!isPlainObject(value)) return pushError(errors, at, "INVALID_CONDITION", "Unsupported value type in condition.");
  for (const [k, v] of Object.entries(value)) {
    if (isReservedKey(k)) pushError(errors, `${at}.${k}`, "RESERVED_KEY", `Reserved key "${k}" is not allowed.`);
    else if ((k === "path" || k === "$bind") && typeof v === "string") validateBindingPath(v, `${at}.${k}`, ctx.allowedScopes, errors);
    else validateConditionNode(v, `${at}.${k}`, depth + 1, ctx, errors);
  }
}

function validateCommandAction(config: unknown, at: string, ctx: GuardContext, errors: PropertyValidationError[]): void {
  if (!isPlainObject(config) || !hasOwn(config, "name")) return pushError(errors, at, "INVALID_COMMAND", "Command action must specify a name.");
  const cmdName = config.name;
  if (typeof cmdName === "string") {
    if (cmdName.trim().length === 0) pushError(errors, `${at}.name`, "INVALID_COMMAND", "Command name must be non-empty.");
    else if (!isCommandAllowed(cmdName, ctx.capabilities)) pushError(errors, `${at}.name`, "COMMAND_NOT_ALLOWED", `Command "${cmdName}" is not permitted by capabilities.commands.`);
    return;
  }
  if (ctx.capabilities?.commands) {
    return pushError(errors, `${at}.name`, "COMMAND_NOT_ALLOWED", "Dynamic command names are rejected when capabilities.commands is set.");
  }
  if (isPlainObject(cmdName) && typeof cmdName.$bind === "string") return validateBindingPath(cmdName.$bind, `${at}.name.$bind`, ctx.allowedScopes, errors);
  pushError(errors, `${at}.name`, "INVALID_COMMAND", "Command name must be a string or binding.");
}

function validateActionFields(
  kind: string,
  config: Record<string, unknown>,
  at: string,
  depth: number,
  ctx: GuardContext,
  errors: PropertyValidationError[],
): void {
  for (const field of ACTION_PATH_FIELDS) {
    if (typeof config[field] === "string" && hasReservedPathSegment(config[field])) {
      pushError(errors, `${at}.${field}`, "RESERVED_KEY", `Action path "${config[field]}" contains a reserved segment.`);
    }
  }
  if ((kind === "api" || kind === "download") && typeof config.url === "string" && !isSafeUrl(config.url)) {
    pushError(errors, `${at}.url`, "UNSAFE_URL", "Action URL uses a disallowed scheme.");
  }
  if (kind === "navigate" && typeof config.route === "string" && !isSafeUrl(config.route)) {
    pushError(errors, `${at}.route`, "UNSAFE_URL", "Navigation route uses a disallowed scheme.");
  }
  for (const field of NESTED_ACTION_FIELDS) {
    if (hasOwn(config, field) && config[field] !== undefined) validateActionSpec(config[field], `${at}.${field}`, depth + 1, ctx, errors);
  }
}

export function validateActionSpec(
  spec: unknown,
  at: string,
  depth: number,
  ctx: GuardContext,
  errors: PropertyValidationError[],
): void {
  if (depth > ctx.maxDepth) return pushError(errors, at, "MAX_DEPTH_EXCEEDED", `Action nesting exceeds maximum (${ctx.maxDepth}).`);
  if (Array.isArray(spec)) {
    spec.forEach((item, idx) => validateActionSpec(item, `${at}[${idx}]`, depth + 1, ctx, errors));
    return;
  }
  if (!isPlainObject(spec)) return pushError(errors, at, "INVALID_ACTION", "Event actions must be declarative objects or arrays.");
  const keys = Object.keys(spec);
  if (keys.length !== 1 || !ALLOWED_ACTION_KEYS.has(keys[0])) {
    return pushError(errors, at, "INVALID_ACTION", "Action must declare exactly one supported action key.");
  }
  const [kind] = keys;
  const config = spec[kind];
  if (kind === "sequence") {
    if (!Array.isArray(config)) return pushError(errors, `${at}.sequence`, "INVALID_ACTION", "Sequence action requires an array.");
    config.forEach((item, idx) => validateActionSpec(item, `${at}.sequence[${idx}]`, depth + 1, ctx, errors));
    return;
  }
  if (kind === "command") validateCommandAction(config, `${at}.command`, ctx, errors);
  if (isPlainObject(config)) validateActionFields(kind, config, `${at}.${kind}`, depth, ctx, errors);
}
