import { useRuntimeLocale } from "../../i18n/runtimeMessagesContext";
import { findRuntimeMessageCatalog, runtimeMessagesId } from "../../i18n/runtimeMessages";
import type { AiState } from "./schema";

export interface AiSurfaceProps {
  className?: string;
  state?: AiState;
  locale?: AiLocale;
  labels?: Partial<AiMessages>;
}

/** Localized labels for opt-in AI UI components (`en` and `id`). */
export type AiLocale = "en" | "id";

export interface AiMessages {
  loading: string;
  loadError: string;
  kindDraft: string;
  kindReview: string;
  diffBlank: string;
  citationsHeading: string;
  citationRevoked: string;
  citationRevokedNote: string;
  citationUnsafeUrl: string;
  citationEmpty: string;
  audiencePublic: string;
  audienceInternal: string;
  audiencePrivate: string;
  threadAriaLabel: string;
  roleUser: string;
  roleAssistant: string;
  roleSystem: string;
  aiOffTitle: string;
  aiOffDescription: string;
  threadEmpty: string;
  diffHeading: string;
  diffCaption: string;
  diffField: string;
  diffBefore: string;
  diffAfter: string;
  diffRisk: string;
  diffEmpty: string;
  diffReadOnly: string;
  diffNeedsEvidence: string;
  diffApprove: string;
  diffReject: string;
  riskLow: string;
  riskMedium: string;
  riskHigh: string;
  timelineHeading: string;
  timelineEmpty: string;
  stepReadOnly: string;
  stepWriteAllowed: string;
  kindResearch: string;
  kindAnalysis: string;
  kindAction: string;
  kindApproval: string;
  statusPending: string;
  statusRunning: string;
  statusCompleted: string;
  statusFailed: string;
  statusBlocked: string;
}

export const AI_MESSAGES_EN: AiMessages = {
  loading: "Loading…",
  loadError: "Unable to show this content.",
  kindDraft: "Draft",
  kindReview: "Review",
  diffBlank: "No value",
  citationsHeading: "Sources",
  citationRevoked: "Revoked",
  citationRevokedNote: "Source revoked and unavailable.",
  citationUnsafeUrl: "Link removed (unsafe URL).",
  citationEmpty: "No sources cited.",
  audiencePublic: "Public",
  audienceInternal: "Internal",
  audiencePrivate: "Private",
  threadAriaLabel: "AI conversation",
  roleUser: "You",
  roleAssistant: "Assistant",
  roleSystem: "System",
  aiOffTitle: "AI assistant is turned off",
  aiOffDescription: "No AI requests are sent while AI mode is off.",
  threadEmpty: "No messages yet.",
  diffHeading: "Review proposed changes",
  diffCaption: "Proposed field changes require explicit human approval before commit.",
  diffField: "Field",
  diffBefore: "Before",
  diffAfter: "After",
  diffRisk: "Risk",
  diffEmpty: "No changes proposed.",
  diffReadOnly: "Read-only view: approval actions are disabled.",
  diffNeedsEvidence: "A decision needs at least one current source.",
  diffApprove: "Approve",
  diffReject: "Reject",
  riskLow: "Low",
  riskMedium: "Medium",
  riskHigh: "High",
  timelineHeading: "Mission timeline",
  timelineEmpty: "No mission steps recorded.",
  stepReadOnly: "Read-only",
  stepWriteAllowed: "Write allowed",
  kindResearch: "Research",
  kindAnalysis: "Analysis",
  kindAction: "Action",
  kindApproval: "Approval",
  statusPending: "Pending",
  statusRunning: "Running",
  statusCompleted: "Completed",
  statusFailed: "Failed",
  statusBlocked: "Blocked",
};

export const AI_MESSAGES_ID: AiMessages = {
  loading: "Memuat…",
  loadError: "Konten ini tidak dapat ditampilkan.",
  kindDraft: "Draf",
  kindReview: "Tinjauan",
  diffBlank: "Tanpa nilai",
  citationsHeading: "Sumber",
  citationRevoked: "Dicabut",
  citationRevokedNote: "Sumber telah dicabut dan tidak tersedia.",
  citationUnsafeUrl: "Tautan dihapus (URL tidak aman).",
  citationEmpty: "Tidak ada sumber yang dikutip.",
  audiencePublic: "Publik",
  audienceInternal: "Internal",
  audiencePrivate: "Privat",
  threadAriaLabel: "Percakapan AI",
  roleUser: "Anda",
  roleAssistant: "Asisten",
  roleSystem: "Sistem",
  aiOffTitle: "Asisten AI dinonaktifkan",
  aiOffDescription: "Tidak ada permintaan AI yang dikirim saat mode AI nonaktif.",
  threadEmpty: "Belum ada pesan.",
  diffHeading: "Tinjau perubahan yang diusulkan",
  diffCaption: "Perubahan kolom yang diusulkan memerlukan persetujuan manusia secara eksplisit sebelum disimpan.",
  diffField: "Kolom",
  diffBefore: "Sebelum",
  diffAfter: "Sesudah",
  diffRisk: "Risiko",
  diffEmpty: "Tidak ada perubahan yang diusulkan.",
  diffReadOnly: "Tampilan hanya-baca: tindakan persetujuan dinonaktifkan.",
  diffNeedsEvidence: "Keputusan memerlukan minimal satu sumber yang masih berlaku.",
  diffApprove: "Setujui",
  diffReject: "Tolak",
  riskLow: "Rendah",
  riskMedium: "Sedang",
  riskHigh: "Tinggi",
  timelineHeading: "Linimasa misi",
  timelineEmpty: "Belum ada langkah misi yang dicatat.",
  stepReadOnly: "Hanya baca",
  stepWriteAllowed: "Boleh menulis",
  kindResearch: "Riset",
  kindAnalysis: "Analisis",
  kindAction: "Tindakan",
  kindApproval: "Persetujuan",
  statusPending: "Menunggu",
  statusRunning: "Berjalan",
  statusCompleted: "Selesai",
  statusFailed: "Gagal",
  statusBlocked: "Diblokir",
};

export function resolveAiMessages(locale: AiLocale = "en", overrides?: Partial<AiMessages>): AiMessages {
  const base = locale === "id" ? AI_MESSAGES_ID : AI_MESSAGES_EN;
  const messages = { ...base };
  for (const key of Object.keys(messages) as Array<keyof AiMessages>) {
    const value = overrides?.[key];
    if (typeof value === "string" && value.trim()) messages[key] = value;
  }
  return messages;
}

export function useAiMessages({ locale, labels }: AiSurfaceProps) {
  const runtimeLocale = useRuntimeLocale();
  const resolved = findRuntimeMessageCatalog(locale ?? runtimeLocale);
  return resolveAiMessages(resolved === runtimeMessagesId ? "id" : "en", labels);
}
