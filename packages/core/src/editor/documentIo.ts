import type { UIDLDocument } from "../types";
import { DocumentSchema } from "../schemas/document";

export interface EditorValidationIssue {
  path: string;
  message: string;
  severity: "error" | "warning";
}

export function toValidationIssues(error: {
  issues: Array<{ path: readonly PropertyKey[]; message: string }>;
}): EditorValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    message: issue.message,
    severity: "error",
  }));
}

export function validateDocumentIssues(document: UIDLDocument): EditorValidationIssue[] {
  const result = DocumentSchema.safeParse(document);
  return result.success ? [] : toValidationIssues(result.error);
}

export function downloadDocumentJson(document: UIDLDocument): void {
  const json = JSON.stringify(document, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement("a");
  link.href = url;
  link.download = `${document.name || "document"}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export function readDocumentFile(options: {
  file: File;
  onValid: (document: UIDLDocument) => void;
  onInvalid: (issues: EditorValidationIssue[]) => void;
}): void {
  const { file, onValid, onInvalid } = options;
  const reader = new FileReader();
  reader.onload = (loadEvent) => {
    try {
      const parsed = JSON.parse(loadEvent.target?.result as string);
      const result = DocumentSchema.safeParse(parsed);
      if (!result.success) {
        onInvalid(toValidationIssues(result.error));
        return;
      }
      onValid(result.data);
    } catch {
      onInvalid([{ path: "file", message: "Invalid JSON file", severity: "error" }]);
    }
  };
  reader.readAsText(file);
}
