import * as z from "zod";

export const AiModeSchema = z.enum(["off", "assist", "mission"]);
export type AiMode = z.infer<typeof AiModeSchema>;
export const AiAudienceSchema = z.enum(["public", "portal", "internal"]);
export type AiAudience = z.infer<typeof AiAudienceSchema>;
export const AiStateSchema = z.enum(["ready", "loading", "error"]);
export type AiState = z.infer<typeof AiStateSchema>;

const identifier = z.string().min(1).max(128);
const title = z.string().trim().min(1).max(512);
const timestamp = z.iso.datetime({ offset: true }).optional();

export const SourceCitationSchema = z.strictObject({
  id: identifier,
  title,
  url: z.string().max(2048).optional(),
  audience: AiAudienceSchema.or(z.literal("private")),
  revoked: z.boolean().optional(),
});
export type SourceCitation = z.infer<typeof SourceCitationSchema>;
export type SourceAudience = SourceCitation["audience"];

export const SourceListSchema = z.array(SourceCitationSchema).max(100);
export const ConversationMessageSchema = z.strictObject({
  id: identifier,
  role: z.enum(["user", "assistant", "system"]),
  content: z.string().max(32768),
  audience: AiAudienceSchema,
  createdAt: timestamp,
  sources: SourceListSchema.optional(),
});
export type ConversationMessage = z.infer<typeof ConversationMessageSchema>;
export type ConversationRole = ConversationMessage["role"];

const displayValue = z.union([z.string().max(4096), z.number(), z.boolean(), z.null()]);
export const ApprovalDiffEntrySchema = z.strictObject({
  field: title,
  before: displayValue,
  after: displayValue,
  risk: z.enum(["low", "medium", "high"]).optional(),
});
export type ApprovalDiffEntry = z.infer<typeof ApprovalDiffEntrySchema>;
export type DiffRiskLevel = NonNullable<ApprovalDiffEntry["risk"]>;

export const MissionStepSchema = z.strictObject({
  stepId: identifier,
  title,
  stepKind: z.enum(["research", "analysis", "draft", "review", "action", "approval"]),
  status: z.enum(["pending", "running", "completed", "failed", "blocked"]),
  writeAllowed: z.boolean(),
  summary: z.string().max(4096).optional(),
  timestamp,
});
export type MissionStep = z.infer<typeof MissionStepSchema>;
export type MissionStepKind = MissionStep["stepKind"];
export type MissionStepStatus = MissionStep["status"];

export const ThreadSchema = z.array(ConversationMessageSchema).max(500);
export const DiffSchema = z.array(ApprovalDiffEntrySchema).max(200);
export const TimelineSchema = z.array(MissionStepSchema).max(500);
