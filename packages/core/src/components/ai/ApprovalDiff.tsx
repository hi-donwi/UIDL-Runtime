import { Badge, Button, type BadgeColor } from "../primitives";
import { cn } from "../../utils/cn";
import { useAiMessages, type AiSurfaceProps, type AiMessages } from "./messages";
import { DiffSchema, SourceListSchema, type ApprovalDiffEntry, type DiffRiskLevel, type SourceCitation } from "./schema";
import { SourceCitations } from "./SourceCitations";
import { SurfaceStatus } from "./SurfaceStatus";

export interface ApprovalDiffProps extends AiSurfaceProps {
  entries: readonly ApprovalDiffEntry[];
  /** Evidence the host fetched for this exact proposal. A decision stays locked without it. */
  sources?: readonly SourceCitation[];
  title?: string;
  readOnly?: boolean;
  onApprove?: () => void;
  onReject?: () => void;
}

const RISK_META: Record<DiffRiskLevel, [BadgeColor, keyof AiMessages]> = {
  low: ["green", "riskLow"],
  medium: ["yellow", "riskMedium"],
  high: ["red", "riskHigh"],
};

function DiffRow({ entry, text }: { entry: ApprovalDiffEntry; text: AiMessages }) {
  const [color, label] = RISK_META[entry.risk ?? "high"];
  return (
    <tr className="border-t border-gray-200 dark:border-gray-700">
      <th scope="row" className="wrap-anywhere px-2 py-2 text-start font-medium text-gray-900 dark:text-gray-100">
        {entry.field}
      </th>
      <td className="wrap-anywhere whitespace-pre-wrap px-2 py-2 text-red-700 dark:text-red-400">
        {entry.before === null ? text.diffBlank : JSON.stringify(entry.before)}
      </td>
      <td className="wrap-anywhere whitespace-pre-wrap px-2 py-2 text-green-700 dark:text-green-400">
        {entry.after === null ? text.diffBlank : JSON.stringify(entry.after)}
      </td>
      <td className="px-2 py-2">
        <Badge variant="pill" color={color}>{text[label]}</Badge>
      </td>
    </tr>
  );
}

function DiffTable({ entries, text }: { entries: ApprovalDiffEntry[]; text: AiMessages }) {
  if (!entries.length) return <p className="text-xs text-gray-600 dark:text-gray-400">{text.diffEmpty}</p>;
  return (
    <div role="region" tabIndex={0} aria-label={text.diffHeading} className="w-full overflow-x-auto">
      <table className="w-full text-xs">
        <caption className="sr-only">{text.diffCaption}</caption>
        <thead>
          <tr className="bg-gray-50 text-gray-700 dark:bg-gray-800 dark:text-gray-300">
            {[text.diffField, text.diffBefore, text.diffAfter, text.diffRisk].map((heading, index) => (
              <th key={index} scope="col" className="px-2 py-2 text-start font-semibold">{heading}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, index) => (
            <DiffRow key={`${entry.field}:${index}`} entry={entry} text={text} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A withdrawn or malformed source invalidates the whole proposal, not only the citation. */
function parseProposal(entries: unknown, sources: unknown) {
  const diff = DiffSchema.safeParse(entries);
  const evidence = SourceListSchema.safeParse(sources);
  if (!diff.success || !evidence.success || evidence.data.some((source) => source.revoked)) return null;
  return { entries: diff.data, sources: evidence.data };
}

/** Only a trusted React host can opt into interactive review and supply the callbacks. */
export function ApprovalDiff({
  entries, sources = [], title, readOnly = true, state = "ready", onApprove, onReject, ...ui
}: ApprovalDiffProps) {
  const text = useAiMessages(ui);
  const proposal = state === "ready" ? parseProposal(entries, sources) : null;
  if (!proposal) return <SurfaceStatus state={state} text={text} />;
  const heading = title ?? text.diffHeading;
  const locked = readOnly !== false || !proposal.entries.length || !proposal.sources.length;
  return (
    <section aria-label={heading} className={cn(
      "space-y-3 rounded-md border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900",
      ui.className,
    )}>
      <div className="space-y-1">
        <h3 className="wrap-anywhere text-sm font-semibold text-gray-900 dark:text-gray-100">{heading}</h3>
        <p className="text-xs text-gray-600 dark:text-gray-400">{text.diffCaption}</p>
      </div>
      <DiffTable entries={proposal.entries} text={text} />
      {proposal.sources.length > 0 ? (
        <SourceCitations sources={proposal.sources} audience="internal" locale={ui.locale} labels={ui.labels} />
      ) : (
        !readOnly && <p className="text-xs text-gray-600 dark:text-gray-400">{text.diffNeedsEvidence}</p>
      )}
      {readOnly && <p className="text-xs text-gray-600 dark:text-gray-400">{text.diffReadOnly}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="secondary" disabled={locked || !onReject} onClick={locked ? undefined : onReject}>
          {text.diffReject}
        </Button>
        <Button type="button" variant="primary" disabled={locked || !onApprove} onClick={locked ? undefined : onApprove}>
          {text.diffApprove}
        </Button>
      </div>
    </section>
  );
}
