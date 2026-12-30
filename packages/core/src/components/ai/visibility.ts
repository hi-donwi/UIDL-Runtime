import type { AiAudience, AiMode, ConversationMessage, SourceAudience } from "./schema";

export function isAiEnabled(mode: AiMode | undefined, audience: AiAudience): boolean {
  return (mode === "assist" && ["public", "portal", "internal"].includes(audience))
    || (mode === "mission" && audience === "internal");
}

export function isVisibleTo(source: SourceAudience, viewer: AiAudience): boolean {
  if (viewer === "internal") return true;
  if (viewer === "portal") return source === "public" || source === "portal";
  return viewer === "public" && source === "public";
}

export function canDisplayMessage(message: ConversationMessage, viewer: AiAudience): boolean {
  if (!isVisibleTo(message.audience, viewer)) return false;
  if (message.role === "system" && viewer !== "internal") return false;
  if (message.role === "assistant" && !message.sources?.length) return false;
  return !message.sources?.some((source) => source.revoked || !isVisibleTo(source.audience, viewer));
}
