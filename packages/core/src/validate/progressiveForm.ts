import { formatMessage } from "../i18n/runtimeMessages";
import { hasOwn } from "../utils/hasOwn";

export type ProgressiveLocale = "en" | "id";

export type ProgressiveValidationCode =
  | "required" | "minLength" | "maxLength" | "pattern" | "min" | "max" | "integer" | "enum" | "email";

export type ProgressiveValidationMessageKey = `validation.${ProgressiveValidationCode}`;

export interface ProgressiveFieldConstraint {
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  /** A reviewed pattern supplied by the host. Never evaluate expressions from form input. */
  pattern?: string | RegExp;
  min?: number;
  max?: number;
  integer?: boolean;
  enum?: readonly (string | number | boolean)[];
  email?: boolean;
}

export type ProgressiveFormSchema = Record<string, ProgressiveFieldConstraint>;

export interface ProgressiveFieldError {
  code: ProgressiveValidationCode;
  messageKey: ProgressiveValidationMessageKey;
  params?: Record<string, string | number>;
}

export interface ProgressiveFormValidationResult {
  valid: boolean;
  fieldErrors: Record<string, ProgressiveFieldError>;
}

export const PROGRESSIVE_VALIDATION_MESSAGES: Record<
  ProgressiveLocale,
  Record<ProgressiveValidationMessageKey, string>
> = {
  en: {
    "validation.required": "This field is required.",
    "validation.minLength": "Must be at least {min} characters.",
    "validation.maxLength": "Must be at most {max} characters.",
    "validation.pattern": "Value does not match the required format.",
    "validation.min": "Must be at least {min}.",
    "validation.max": "Must be at most {max}.",
    "validation.integer": "Must be a whole number.",
    "validation.enum": "Must be one of the allowed options.",
    "validation.email": "Must be a valid email address.",
  },
  id: {
    "validation.required": "Kolom ini wajib diisi.",
    "validation.minLength": "Minimal {min} karakter.",
    "validation.maxLength": "Maksimal {max} karakter.",
    "validation.pattern": "Nilai tidak sesuai format yang diminta.",
    "validation.min": "Nilai minimal {min}.",
    "validation.max": "Nilai maksimal {max}.",
    "validation.integer": "Harus berupa bilangan bulat.",
    "validation.enum": "Harus salah satu pilihan yang tersedia.",
    "validation.email": "Harus berupa alamat email yang valid.",
  },
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const makeError = (
  code: ProgressiveValidationCode,
  params?: Record<string, string | number>,
): ProgressiveFieldError =>
  params ? { code, messageKey: `validation.${code}`, params } : { code, messageKey: `validation.${code}` };

function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return value.trim().length === 0;
  return Array.isArray(value) && value.length === 0;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function matchesPattern(value: string, pattern: string | RegExp): boolean {
  try {
    return new RegExp(pattern).test(value);
  } catch {
    return false;
  }
}

function checkStringRules(value: unknown, c: ProgressiveFieldConstraint): ProgressiveFieldError | null {
  if (c.minLength === undefined && c.maxLength === undefined && !c.email && c.pattern === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    if (c.email) return makeError("email");
    if (c.pattern !== undefined) return makeError("pattern");
    return c.minLength !== undefined
      ? makeError("minLength", { min: c.minLength })
      : makeError("maxLength", { max: c.maxLength ?? 0 });
  }
  if (c.minLength !== undefined && value.length < c.minLength) return makeError("minLength", { min: c.minLength });
  if (c.maxLength !== undefined && value.length > c.maxLength) return makeError("maxLength", { max: c.maxLength });
  if (c.email && !EMAIL_RE.test(value)) return makeError("email");
  if (c.pattern !== undefined && !matchesPattern(value, c.pattern)) return makeError("pattern");
  return null;
}

function checkNumberRules(value: unknown, c: ProgressiveFieldConstraint): ProgressiveFieldError | null {
  if (!c.integer && c.min === undefined && c.max === undefined) return null;
  const num = toFiniteNumber(value);
  if (num === null) {
    if (c.integer) return makeError("integer");
    return c.min !== undefined ? makeError("min", { min: c.min }) : makeError("max", { max: c.max ?? 0 });
  }
  if (c.integer && !Number.isSafeInteger(num)) return makeError("integer");
  if (c.min !== undefined && num < c.min) return makeError("min", { min: c.min });
  if (c.max !== undefined && num > c.max) return makeError("max", { max: c.max });
  return null;
}

/** Validates one field value against schema constraints. */
export function validateProgressiveField(
  value: unknown,
  constraint: ProgressiveFieldConstraint,
): ProgressiveFieldError | null {
  if (isEmptyValue(value)) return constraint.required ? makeError("required") : null;
  if (constraint.enum !== undefined && !constraint.enum.includes(value as string | number | boolean)) {
    return makeError("enum");
  }
  return checkStringRules(value, constraint) ?? checkNumberRules(value, constraint);
}

/** Validates form values against schema constraints and returns client-side field hints. */
export function validateProgressiveForm(
  values: Record<string, unknown>,
  schema: ProgressiveFormSchema,
): ProgressiveFormValidationResult {
  const fieldErrors: Record<string, ProgressiveFieldError> = Object.create(null);
  for (const [field, constraint] of Object.entries(schema)) {
    const error = validateProgressiveField(hasOwn(values, field) ? values[field] : undefined, constraint);
    if (error) fieldErrors[field] = error;
  }
  return { valid: Object.keys(fieldErrors).length === 0, fieldErrors };
}

/** Formats a progressive field error message using the `en` or `id` catalog. */
export function formatProgressiveValidationError(
  error: ProgressiveFieldError,
  locale: ProgressiveLocale = "en",
): string {
  const catalog = PROGRESSIVE_VALIDATION_MESSAGES[locale === "id" ? "id" : "en"];
  return formatMessage(catalog[error.messageKey], error.params);
}

export interface ProgressiveHintOptions {
  value: unknown;
  constraint: ProgressiveFieldConstraint;
  errorId: string;
  locale?: ProgressiveLocale;
  touched?: boolean;
  submitted?: boolean;
}

/** Optional advice for a host field. It does not intercept a submit or replace server errors. */
export function progressiveFieldHint(options: ProgressiveHintOptions) {
  if (!options.touched && !options.submitted) return null;
  const error = validateProgressiveField(options.value, options.constraint);
  if (!error) return null;
  return {
    message: formatProgressiveValidationError(error, options.locale),
    inputProps: { "aria-invalid": true, "aria-describedby": options.errorId },
    messageProps: { role: "alert", id: options.errorId },
  } as const;
}
