import { Badge, type BadgeColor } from "../primitives";
import { sanitizeRichTextUrl } from "../richTextParser";
import { cn } from "../../utils/cn";
import { useAiMessages, type AiMessages, type AiSurfaceProps } from "./messages";
import { SourceListSchema, type AiAudience, type SourceAudience, type SourceCitation } from "./schema";
import { SurfaceStatus } from "./SurfaceStatus";
import { isVisibleTo } from "./visibility";

export interface SourceCitationsProps extends AiSurfaceProps {
  sources: readonly SourceCitation[];
  audience?: AiAudience;
}

const AUDIENCE_META: Record<SourceAudience, [BadgeColor, keyof AiMessages]> = {
  public: ["green", "audiencePublic"],
  internal: ["blue", "audienceInternal"],
  private: ["orange", "audiencePrivate"],
  portal: ["orange", "audiencePrivate"],
};

function CitationItem({ source, text }: { source: SourceCitation; text: AiMessages }) {
  const [color, label] = AUDIENCE_META[source.audience];
  const href = source.revoked ? undefined : sanitizeRichTextUrl(source.url);
  return (
    <li
      data-revoked={source.revoked === true}
      className="rounded border border-gray-200 bg-white p-2 dark:border-gray-700 dark:bg-gray-800"
    >
      <div className="flex flex-wrap items-center gap-2">
        {source.revoked ? (
          <Badge variant="pill" color="red">{text.citationRevoked}</Badge>
        ) : href ? (
          <a href={href} target="_blank" rel="noopener noreferrer"
            className="wrap-anywhere font-medium text-blue-700 underline dark:text-blue-400">
            {source.title}
          </a>
        ) : (
          <span className="wrap-anywhere font-medium">{source.title}</span>
        )}
        <Badge variant="pill" color={color}>{text[label]}</Badge>
      </div>
      {source.revoked && <p className="mt-1">{text.citationRevokedNote}</p>}
      {!source.revoked && source.url && !href && <p className="mt-1">{text.citationUnsafeUrl}</p>}
    </li>
  );
}

/** Only render citations already projected by the host for this audience. */
export function SourceCitations({ sources, audience = "public", state = "ready", ...ui }: SourceCitationsProps) {
  const text = useAiMessages(ui);
  const result = state === "ready" && SourceListSchema.safeParse(sources);
  if (!result || !result.success) return <SurfaceStatus state={state} text={text} />;
  const visible = result.data.filter((item) => isVisibleTo(item.audience, audience));
  return (
    <section aria-label={text.citationsHeading}
      className={cn("space-y-2 text-xs text-gray-700 dark:text-gray-300", ui.className)}>
      <h3 className="font-semibold">{text.citationsHeading}</h3>
      {visible.length === 0 ? <p>{text.citationEmpty}</p> : (
        <ul className="space-y-1">
          {visible.map((source, index) => (
            <CitationItem key={`${source.id}:${index}`} source={source} text={text} />
          ))}
        </ul>
      )}
    </section>
  );
}
