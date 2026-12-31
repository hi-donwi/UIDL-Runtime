export interface FieldMessages {
  help?: string;
  error?: string;
}

/** The ids of a control's help and error text, for `aria-describedby`. */
export function describedBy(fieldId: string, { help, error }: FieldMessages, own?: string): string | undefined {
  const ids = [own, help ? `${fieldId}-help` : undefined, error ? `${fieldId}-error` : undefined];
  return ids.filter(Boolean).join(" ") || undefined;
}
