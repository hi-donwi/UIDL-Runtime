import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { progressiveFieldHint, validateProgressiveField, validateProgressiveForm } from "../../index";

describe("progressive hints (U08/U34)", () => {
  it("safely reports prototype-named fields without inheriting values", () => {
    const result = validateProgressiveForm({}, JSON.parse('{"__proto__":{"required":true},"constructor":{"required":true}}'));
    expect(result.valid).toBe(false);
    expect(Object.keys(result.fieldErrors)).toEqual(["__proto__", "constructor"]);
    expect(result.fieldErrors.__proto__.code).toBe("required");
  });

  it("does not mutate host patterns and rejects non-decimal integers", () => {
    const pattern = /^CODE$/g;
    expect(validateProgressiveField("CODE", { pattern })).toBeNull();
    expect(pattern.lastIndex).toBe(0);
    for (const value of ["0xff", "1e3", "9007199254740993", true]) {
      expect(validateProgressiveField(value, { integer: true })?.code).toBe("integer");
    }
  });

  it("exposes live, linked messages only on blur or submit and leaves valid fields alone", () => {
    const options = { errorId: "qty-error", locale: "id", value: 1, constraint: { min: 2 } } as const;
    expect(progressiveFieldHint(options)).toBeNull();
    expect(progressiveFieldHint({ ...options, touched: true, value: 2 })).toBeNull();
    const hint = progressiveFieldHint({ ...options, submitted: true })!;
    render(<><input aria-label="Qty" {...hint.inputProps} /><span {...hint.messageProps}>{hint.message}</span></>);
    expect(screen.getByRole("textbox")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("textbox")).toHaveAccessibleDescription("Nilai minimal 2.");
    expect(screen.getByRole("alert")).toHaveTextContent("Nilai minimal 2.");
    expect(progressiveFieldHint({ ...options, touched: true })).toEqual(hint);
  });
});
