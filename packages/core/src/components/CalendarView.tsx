import { useRef, useState, type HTMLAttributes, type KeyboardEvent } from "react";
import { Badge } from "./primitives";
import { useRuntimeLocale, useRuntimeMessages } from "../i18n/runtimeMessagesContext";
import { cn } from "../utils/cn";
import { formatEventTimeRange, nextCalendarFocusIndex, sortAndGroupCalendarEvents, type CalendarEventItem } from "./calendarUtils";

export interface CalendarViewProps extends HTMLAttributes<HTMLElement> {
  title?: string;
  events?: CalendarEventItem[];
  emptyMessage?: string;
  locale?: string;
  viewMode?: "agenda" | "schedule";
  selectedEventId?: string;
  onEventSelect?: (event: CalendarEventItem) => void;
}

/** Dependency-free, keyboard-navigable agenda/schedule view. */
export function CalendarView({
  title,
  events = [],
  emptyMessage,
  locale,
  viewMode = "agenda",
  selectedEventId,
  onEventSelect,
  className,
  "aria-label": ariaLabel,
  ...props
}: CalendarViewProps) {
  const messages = useRuntimeMessages();
  const runtimeLocale = useRuntimeLocale();
  const effectiveLocale = locale ?? runtimeLocale;
  const groups = sortAndGroupCalendarEvents(events, { locale: effectiveLocale, noDateLabel: messages.calendarNoDate });
  const offsets = groups.map((_, i) => groups.slice(0, i).reduce((n, g) => n + g.events.length, 0));
  const total = groups.reduce((n, g) => n + g.events.length, 0);
  const [focused, setFocused] = useState(0);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const active = total > 0 ? Math.min(focused, total - 1) : 0;

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const next = nextCalendarFocusIndex(e.key, i, total);
    if (next === undefined) return;
    e.preventDefault();
    setFocused(next);
    refs.current[next]?.focus();
  };

  return (
    <section {...props} aria-label={ariaLabel ?? title ?? messages.calendarAgendaLabel} data-view-mode={viewMode} className={cn("flex flex-col gap-3", className)}>
      {title && <h3 className="text-base font-semibold">{title}</h3>}
      {total === 0 ? (
        <p className="rounded border border-gray-200 py-6 text-center text-sm text-gray-500 dark:border-gray-700">{emptyMessage ?? messages.calendarEmpty}</p>
      ) : (
        groups.map((group, gi) => (
          <div key={group.dateKey} className="flex flex-col gap-2">
            <h4 className="text-xs font-semibold uppercase text-gray-600 dark:text-gray-400">{group.label}</h4>
            <ul role="list" className="flex flex-col gap-2">
              {group.events.map((item, ii) => {
                const i = offsets[gi] + ii;
                const selected = selectedEventId !== undefined && selectedEventId === item.id;
                return (
                  <li key={item.id}>
                    <button
                      ref={(el) => { refs.current[i] = el; }}
                      type="button"
                      tabIndex={i === active ? 0 : -1}
                      aria-pressed={selectedEventId !== undefined ? selected : undefined}
                      onFocus={() => setFocused(i)}
                      onKeyDown={(e) => onKeyDown(e, i)}
                      onClick={() => onEventSelect?.(item)}
                      className={cn("flex w-full items-center justify-between gap-2 rounded border p-3 text-left dark:border-gray-700", selected ? "border-blue-500" : "border-gray-200")}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{item.title}</div>
                        <div className="flex flex-wrap gap-x-3 text-xs text-gray-500 dark:text-gray-400">
                          <time dateTime={item.start}>{formatEventTimeRange(item.start, item.end, effectiveLocale)}</time>
                          {item.location && <span>{item.location}</span>}
                        </div>
                      </div>
                      {item.status && <Badge variant="pill" color="gray" label={item.status} />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
