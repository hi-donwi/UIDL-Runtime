import { Badge, type BadgeColor } from "../primitives";
import { cn } from "../../utils/cn";
import { useAiMessages, type AiMessages, type AiSurfaceProps } from "./messages";
import { TimelineSchema, type MissionStep, type MissionStepKind, type MissionStepStatus } from "./schema";
import { SurfaceStatus } from "./SurfaceStatus";

export interface MissionTimelineProps extends AiSurfaceProps {
  steps: readonly MissionStep[];
}

const KIND_META: Record<MissionStepKind, [BadgeColor, keyof AiMessages]> = {
  research: ["blue", "kindResearch"],
  analysis: ["indigo", "kindAnalysis"],
  draft: ["gray", "kindDraft"],
  review: ["teal", "kindReview"],
  action: ["purple", "kindAction"],
  approval: ["teal", "kindApproval"],
};

const STATUS_META: Record<MissionStepStatus, [BadgeColor, keyof AiMessages]> = {
  pending: ["gray", "statusPending"],
  running: ["blue", "statusRunning"],
  completed: ["green", "statusCompleted"],
  failed: ["red", "statusFailed"],
  blocked: ["orange", "statusBlocked"],
};

function TimelineStepItem({ step, text }: { step: MissionStep; text: AiMessages }) {
  const [kindColor, kindKey] = KIND_META[step.stepKind];
  const [statusColor, statusKey] = STATUS_META[step.status];
  const readOnly = step.stepKind !== "action" || !step.writeAllowed || step.status === "blocked";
  return (
    <li
      data-step-id={step.stepId}
      data-step-kind={step.stepKind}
      data-read-only={readOnly}
      className="flex flex-col gap-2 rounded-md border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="wrap-anywhere text-sm font-medium text-gray-900 dark:text-gray-100">{step.title}</span>
        {step.timestamp && (
          <time dateTime={step.timestamp} className="text-xs text-gray-600 dark:text-gray-400">
            {step.timestamp}
          </time>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="pill" color={kindColor}>{text[kindKey]}</Badge>
        <Badge variant="pill" color={statusColor}>{text[statusKey]}</Badge>
        <Badge variant="pill" color={readOnly ? "gray" : "orange"}>
          {readOnly ? text.stepReadOnly : text.stepWriteAllowed}
        </Badge>
      </div>
      {step.summary && <p className="wrap-anywhere text-xs text-gray-600 dark:text-gray-400">{step.summary}</p>}
    </li>
  );
}

/** Chronological view of host-projected steps. Does not execute actions. */
export function MissionTimeline({ steps, state = "ready", ...ui }: MissionTimelineProps) {
  const text = useAiMessages(ui);
  const result = state === "ready" && TimelineSchema.safeParse(steps);
  if (!result || !result.success) return <SurfaceStatus state={state} text={text} />;
  return (
    <section aria-label={text.timelineHeading} className={cn("space-y-3", ui.className)}>
      <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{text.timelineHeading}</h3>
      {result.data.length === 0 ? (
        <p className="text-xs text-gray-600 dark:text-gray-400">{text.timelineEmpty}</p>
      ) : (
        <ol className="space-y-2">
          {result.data.map((step, index) => (
            <TimelineStepItem key={`${step.stepId}:${index}`} step={step} text={text} />
          ))}
        </ol>
      )}
    </section>
  );
}
