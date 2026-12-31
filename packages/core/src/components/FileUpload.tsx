import { useId, useState, type ChangeEvent, type HTMLAttributes } from "react";
import { Badge } from "./Badge";
import { FieldText } from "./controls/Field";
import { formatMessage, type RuntimeMessages } from "../i18n/runtimeMessages";
import { useRuntimeMessages } from "../i18n/runtimeMessagesContext";
import { cn } from "../utils/cn";
import {
  clampProgress,
  formatFileSize,
  isFileActionAllowed,
  normalizeQuarantineStatus,
  parseAcceptList,
  toSafeFilePayload,
  validateSelectedFile,
  type FileUploadActionEvent,
  type FileUploadActionKind,
  type FileUploadItem,
  type FileUploadRejectedItem,
  type FileUploadSelectEvent,
  type QuarantineStatus,
} from "./fileUploadUtils";

export interface FileUploadProps extends HTMLAttributes<HTMLDivElement> {
  label?: string;
  accept?: string | string[];
  maxSizeBytes?: number;
  multiple?: boolean;
  disabled?: boolean;
  files?: FileUploadItem[];
  progress?: number;
  status?: QuarantineStatus | string;
  error?: string;
  emptyMessage?: string;
  onFileSelect?: (event: FileUploadSelectEvent) => void;
  onFileAction?: (event: FileUploadActionEvent) => void;
}

const STATUS_META: Record<QuarantineStatus, [string, keyof RuntimeMessages]> = {
  pending_scan: ["yellow", "fileStatusPendingScan"],
  quarantined: ["orange", "fileStatusQuarantined"],
  clean: ["green", "fileStatusClean"],
  rejected: ["red", "fileStatusRejected"],
};

const BTN_CLS = "uidl-btn uidl-btn-secondary";
const ERR_CLS = "uidl-field-error";
const MUTED_CLS = "uidl-field-help";

function ProgressBar({ value, label }: { value: number; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} className="h-1.5 w-full rounded bg-gray-200 dark:bg-gray-700">
      <div className="h-full rounded bg-blue-600" style={{ width: `${value}%` }} />
    </div>
  );
}

function FileRow({ item, messages, disabled, onAction }: {
  item: FileUploadItem;
  messages: RuntimeMessages;
  disabled?: boolean;
  onAction?: (event: FileUploadActionEvent) => void;
}) {
  const status = normalizeQuarantineStatus(item.status);
  const allowed = isFileActionAllowed(status);
  const pct = clampProgress(item.progress);
  const locked = !allowed || disabled;
  const emit = (action: FileUploadActionKind) => { if (!locked) onAction?.({ action, file: toSafeFilePayload(item) }); };

  return (
    <li className="flex flex-col gap-2 rounded border border-gray-200 p-3 dark:border-gray-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{item.name}</div>
          {typeof item.size === "number" && <div className={MUTED_CLS}>{formatFileSize(item.size)}</div>}
        </div>
        <Badge variant="pill" color={STATUS_META[status][0]} label={messages[STATUS_META[status][1]]} />
      </div>
      {pct !== undefined && <ProgressBar value={pct} label={`${item.name} ${pct}%`} />}
      {item.error && <p role="alert" className={ERR_CLS}>{item.error}</p>}
      {onAction && <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={locked} onClick={() => emit("preview")} className={BTN_CLS}>{messages.fileUploadPreview}</button>
        <button type="button" disabled={locked} onClick={() => emit("download")} className={BTN_CLS}>{messages.fileUploadDownload}</button>
        {!allowed && <span className={MUTED_CLS}>{messages.fileUploadBlockedNotClean}</span>}
      </div>}
    </li>
  );
}

/** Upload surface with accept/size checks, progress, and fail-closed quarantine badges. */
export function FileUpload({
  label,
  accept,
  maxSizeBytes,
  multiple = false,
  disabled = false,
  files = [],
  progress,
  status,
  error,
  emptyMessage,
  onFileSelect,
  onFileAction,
  className,
  ...props
}: FileUploadProps) {
  const inputId = useId();
  const messages = useRuntimeMessages();
  const [rejected, setRejected] = useState<FileUploadRejectedItem[]>([]);
  const acceptList = parseAcceptList(accept);
  const topProgress = clampProgress(progress);
  const topStatus = status !== undefined ? normalizeQuarantineStatus(status) : undefined;

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const accepted: FileUploadSelectEvent["accepted"] = [];
    const nextRejected: FileUploadRejectedItem[] = [];
    for (const file of Array.from(event.target.files ?? [])) {
      const candidate = { name: file.name, size: file.size, type: file.type };
      const check = validateSelectedFile(candidate, { accept: acceptList, maxSizeBytes });
      if (check.ok) accepted.push({ ...candidate, file });
      else nextRejected.push({ ...candidate, reason: check.reason });
    }
    setRejected(nextRejected);
    onFileSelect?.({ accepted, rejected: nextRejected });
    event.target.value = "";
  };

  return (
    <div {...props} className={cn("uidl-upload flex flex-col gap-3", className)}>
      <div className="uidl-upload-drop">
        <div className="flex flex-col gap-0.5">
          {label && <label htmlFor={inputId} className="uidl-field-label">{label}</label>}
          {acceptList.length > 0 && <span className="uidl-field-help">{formatMessage(messages.fileUploadAccepted, { types: acceptList.join(", ") })}</span>}
          {typeof maxSizeBytes === "number" && <span className="uidl-field-help">{formatMessage(messages.fileUploadMaxSize, { size: formatFileSize(maxSizeBytes) })}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {topStatus && <Badge variant="pill" color={STATUS_META[topStatus][0]} label={messages[STATUS_META[topStatus][1]]} />}
          {/* The input precedes its label so that keyboard focus on it can ring the label. */}
          <input id={inputId} type="file" className="uidl-file-input sr-only" accept={acceptList.join(",") || undefined} multiple={multiple} disabled={disabled} aria-invalid={error ? true : undefined} aria-describedby={error ? `${inputId}-error` : undefined} onChange={handleChange} />
          <label htmlFor={inputId} className={cn(BTN_CLS, "cursor-pointer")} aria-disabled={disabled || undefined}>{messages.fileUploadSelect}</label>
        </div>
      </div>
      {topProgress !== undefined && <ProgressBar value={topProgress} label={`${topProgress}%`} />}
      {error && <div role="alert"><FieldText fieldId={inputId} error={error} /></div>}
      {rejected.length > 0 && (
        <ul role="alert" className="space-y-1">
          {rejected.map((item, i) => (
            <li key={`${item.name}-${i}`} className={ERR_CLS}>
              {item.name}: {item.reason === "INVALID_TYPE" ? messages.fileUploadInvalidType : formatMessage(messages.fileUploadFileTooLarge, { size: formatFileSize(maxSizeBytes ?? 0) })}
            </li>
          ))}
        </ul>
      )}
      {files.length === 0
        ? <p className={MUTED_CLS}>{emptyMessage ?? messages.fileUploadEmpty}</p>
        : <ul className="space-y-2">{files.map((item) => <FileRow key={item.id} item={item} messages={messages} disabled={disabled} onAction={onFileAction} />)}</ul>}
    </div>
  );
}
