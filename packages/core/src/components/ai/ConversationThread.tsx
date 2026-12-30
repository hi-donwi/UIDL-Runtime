import { Badge, type BadgeColor } from "../primitives";
import { cn } from "../../utils/cn";
import { useAiMessages, type AiSurfaceProps, type AiMessages } from "./messages";
import { ThreadSchema, type AiAudience, type AiMode, type ConversationMessage, type ConversationRole } from "./schema";
import { SourceCitations } from "./SourceCitations";
import { SurfaceStatus } from "./SurfaceStatus";
import { canDisplayMessage, isAiEnabled } from "./visibility";

export interface ConversationThreadProps extends AiSurfaceProps {
  messages: readonly ConversationMessage[];
  aiMode?: AiMode;
  audience?: AiAudience;
}

const ROLE_META: Record<ConversationRole, [BadgeColor, keyof AiMessages, string]> = {
  user: ["blue", "roleUser", "border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"],
  assistant: ["green", "roleAssistant", "border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-900"],
  system: ["gray", "roleSystem", "border-dashed border-gray-300 bg-gray-50 dark:border-gray-600 dark:bg-gray-900"],
};

interface MessageItemProps {
  message: ConversationMessage;
  audience: AiAudience;
  text: AiMessages;
}

function MessageItem({ message, audience, text }: MessageItemProps) {
  const [color, label, surface] = ROLE_META[message.role];
  return (
    <li data-message-role={message.role} className={cn("flex flex-col gap-2 rounded-md border p-3", surface)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant="pill" color={color}>{text[label]}</Badge>
        {message.createdAt && (
          <time dateTime={message.createdAt} className="text-xs text-gray-600 dark:text-gray-400">
            {message.createdAt}
          </time>
        )}
      </div>
      <p className="wrap-anywhere whitespace-pre-wrap text-sm leading-relaxed text-gray-800 dark:text-gray-200">
        {message.content}
      </p>
      {message.sources?.length ? (
        <SourceCitations
          sources={message.sources} audience={audience} labels={text}
          className="border-t border-gray-200 pt-2 dark:border-gray-700"
        />
      ) : null}
    </li>
  );
}

/** Holds an answer if a referenced source becomes unavailable. Disabled by default. */
export function ConversationThread({
  messages, aiMode, audience = "public", state = "ready", ...ui
}: ConversationThreadProps) {
  const text = useAiMessages(ui);
  if (!isAiEnabled(aiMode, audience)) {
    return (
      <section role="status" aria-label={text.threadAriaLabel}
        className={cn("rounded-md border border-dashed border-gray-300 p-4 text-sm dark:border-gray-600", ui.className)}>
        <p className="font-semibold text-gray-800 dark:text-gray-200">{text.aiOffTitle}</p>
        <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">{text.aiOffDescription}</p>
      </section>
    );
  }
  const result = state === "ready" && ThreadSchema.safeParse(messages);
  if (!result || !result.success) return <SurfaceStatus state={state} text={text} />;
  const visible = result.data.filter((message) => canDisplayMessage(message, audience));
  return (
    <section role="log" aria-live="polite" aria-label={text.threadAriaLabel} className={ui.className}>
      {visible.length === 0 ? (
        <p className="rounded-md border border-dashed border-gray-300 p-3 text-xs text-gray-600 dark:text-gray-400">
          {text.threadEmpty}
        </p>
      ) : (
        <ol className="space-y-3">
          {visible.map((message, index) => (
            <MessageItem key={`${message.id}:${index}`} message={message} audience={audience} text={text} />
          ))}
        </ol>
      )}
    </section>
  );
}
