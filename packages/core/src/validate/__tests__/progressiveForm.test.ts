import { describe, expect, it } from "vitest";
import {
  PROGRESSIVE_VALIDATION_MESSAGES,
  formatProgressiveValidationError,
  validateProgressiveField,
  validateProgressiveForm,
} from "../progressiveForm.js";

describe("progressiveForm (M3-U-R06 / U08 / U34)", () => {
  const schema = {
    name: { required: true, minLength: 3, maxLength: 10 },
    code: { required: true, pattern: /^[A-Z]{2}-\d{2}$/ },
    email: { required: true, email: true },
    quantity: { required: true, integer: true, min: 1, max: 50 },
    role: { required: true, enum: ["viewer", "editor", "admin"] as const },
    note: { maxLength: 5 },
  };

  it("returns valid when all values satisfy constraints", () => {
    const result = validateProgressiveForm(
      {
        name: "Alpha",
        code: "AB-12",
        email: "ops@example.com",
        quantity: 10,
        role: "editor",
        note: "",
      },
      schema,
    );

    expect(result).toEqual({ valid: true, fieldErrors: {} });
  });

  it("validates required, minLength, maxLength, pattern, and email", () => {
    expect(validateProgressiveField("", { required: true })).toEqual({
      code: "required",
      messageKey: "validation.required",
    });
    expect(validateProgressiveField("   ", { required: true })?.code).toBe("required");
    expect(validateProgressiveField("ab", { minLength: 3 })).toEqual({
      code: "minLength",
      messageKey: "validation.minLength",
      params: { min: 3 },
    });
    expect(validateProgressiveField("abcdef", { maxLength: 5 })).toEqual({
      code: "maxLength",
      messageKey: "validation.maxLength",
      params: { max: 5 },
    });
    expect(validateProgressiveField("ab-12", { pattern: "^[A-Z]{2}-\\d{2}$" })?.code).toBe("pattern");
    expect(validateProgressiveField("invalid", { pattern: "[unclosed" })?.code).toBe("pattern");
    expect(validateProgressiveField("not-an-email", { email: true })?.code).toBe("email");
    expect(validateProgressiveField("user@domain.co", { email: true })).toBeNull();
  });

  it("validates integer, min, max, and enum", () => {
    expect(validateProgressiveField(2.5, { integer: true })?.code).toBe("integer");
    expect(validateProgressiveField("abc", { integer: true })?.code).toBe("integer");
    expect(validateProgressiveField("12", { integer: true, min: 1, max: 50 })).toBeNull();
    expect(validateProgressiveField(0, { min: 1 })).toEqual({
      code: "min",
      messageKey: "validation.min",
      params: { min: 1 },
    });
    expect(validateProgressiveField(99, { max: 50 })).toEqual({
      code: "max",
      messageKey: "validation.max",
      params: { max: 50 },
    });
    expect(validateProgressiveField("owner", { enum: ["viewer", "editor"] })?.code).toBe("enum");
    expect(validateProgressiveField("viewer", { enum: ["viewer", "editor"] })).toBeNull();
  });

  it("collects fieldErrors across a form and formats en/id messages", () => {
    const result = validateProgressiveForm(
      { name: "Hi", code: "bad", email: "oops", quantity: 1.5, role: "guest" },
      schema,
    );

    expect(result.valid).toBe(false);
    expect(Object.keys(result.fieldErrors).sort()).toEqual(["code", "email", "name", "quantity", "role"]);
    expect(formatProgressiveValidationError(result.fieldErrors.name, "en")).toBe("Must be at least 3 characters.");
    expect(formatProgressiveValidationError(result.fieldErrors.name, "id")).toBe("Minimal 3 karakter.");
    expect(formatProgressiveValidationError(result.fieldErrors.email, "en")).toBe("Must be a valid email address.");
    expect(formatProgressiveValidationError(result.fieldErrors.email, "id")).toBe("Harus berupa alamat email yang valid.");

    expect(Object.keys(PROGRESSIVE_VALIDATION_MESSAGES.en)).toEqual(
      Object.keys(PROGRESSIVE_VALIDATION_MESSAGES.id),
    );
  });

  it("skips non-required rules for empty optional fields", () => {
    expect(validateProgressiveField(undefined, { email: true, minLength: 3 })).toBeNull();
    expect(validateProgressiveField(null, { integer: true, min: 5 })).toBeNull();
    expect(validateProgressiveField("", { pattern: /^[A-Z]+$/ })).toBeNull();
  });
});
