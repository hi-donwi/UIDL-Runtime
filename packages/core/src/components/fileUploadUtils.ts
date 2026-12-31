import { sanitizeRichTextUrl } from "./richTextParser";

export const QUARANTINE_STATUSES = ["pending_scan", "quarantined", "clean", "rejected"] as const;
export type QuarantineStatus = (typeof QUARANTINE_STATUSES)[number];

const STATUS_SET: ReadonlySet<string> = new Set(QUARANTINE_STATUSES);

export interface FileUploadItem {
  id: string;
  name: string;
  size?: number;
  type?: string;
  progress?: number;
  status?: QuarantineStatus | string;
  error?: string;
  url?: string;
}

export interface FileUploadCandidate {
  name: string;
  size: number;
  type: string;
}

/** An accepted file. `file` holds its bytes: hand it to a host command, not to the document state. */
export interface FileUploadSelection extends FileUploadCandidate {
  file: File;
}

export type FileRejectionReason = "INVALID_TYPE" | "FILE_TOO_LARGE";

export interface FileUploadRejectedItem extends FileUploadCandidate {
  reason: FileRejectionReason;
}

export interface FileUploadSelectEvent {
  accepted: FileUploadSelection[];
  rejected: FileUploadRejectedItem[];
}

export type FileUploadActionKind = "preview" | "download" | "remove";

export interface FileUploadActionEvent {
  action: FileUploadActionKind;
  file: Omit<FileUploadItem, "status" | "url"> & { status: QuarantineStatus; url?: string };
}

/** Fail-closed: unknown or missing status is treated as `pending_scan`, never `clean`. */
export function normalizeQuarantineStatus(status: unknown): QuarantineStatus {
  return typeof status === "string" && STATUS_SET.has(status) ? (status as QuarantineStatus) : "pending_scan";
}

/** Preview/download actions are enabled only when a file has passed scanning (`clean`). */
export function isFileActionAllowed(status: unknown): boolean {
  return normalizeQuarantineStatus(status) === "clean";
}

export function parseAcceptList(accept: string | readonly string[] | undefined): string[] {
  const raw = typeof accept === "string" ? accept.split(",") : Array.isArray(accept) ? accept : [];
  return raw
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function isAcceptedFileType(file: { name: string; type?: string }, accept: readonly string[]): boolean {
  if (accept.length === 0) return true;
  const name = file.name.toLowerCase();
  const mime = (file.type ?? "").toLowerCase();
  return accept.some((rule) => {
    if (rule.startsWith(".")) return name.endsWith(rule);
    if (rule.endsWith("/*")) return mime.startsWith(rule.slice(0, -1));
    return mime === rule;
  });
}

export function validateSelectedFile(
  file: FileUploadCandidate,
  options: { accept?: readonly string[]; maxSizeBytes?: number },
): { ok: true } | { ok: false; reason: FileRejectionReason } {
  const accept = options.accept ?? [];
  if (!isAcceptedFileType(file, accept)) return { ok: false, reason: "INVALID_TYPE" };
  if (typeof options.maxSizeBytes === "number" && options.maxSizeBytes >= 0 && file.size > options.maxSizeBytes) {
    return { ok: false, reason: "FILE_TOO_LARGE" };
  }
  return { ok: true };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

export function clampProgress(progress: unknown): number | undefined {
  if (typeof progress !== "number" || !Number.isFinite(progress)) return undefined;
  return Math.min(100, Math.max(0, Math.round(progress)));
}

export function toSafeFilePayload(item: FileUploadItem): FileUploadActionEvent["file"] {
  const { url, status, ...rest } = item;
  const safeUrl = sanitizeRichTextUrl(url);
  return {
    ...rest,
    status: normalizeQuarantineStatus(status),
    ...(safeUrl ? { url: safeUrl } : {}),
  };
}
