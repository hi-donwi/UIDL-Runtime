export interface CalendarEventItem {
  id: string;
  title: string;
  start: string;
  end?: string;
  status?: string;
  location?: string;
  [key: string]: unknown;
}

export interface CalendarEventGroup {
  dateKey: string;
  label: string;
  events: CalendarEventItem[];
}

const ISO_DATE_PREFIX_RE = /^(\d{4}-\d{2}-\d{2})/;

export function parseEventTime(value: unknown): number | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function dateKeyOf(start: string): string {
  const prefix = ISO_DATE_PREFIX_RE.exec(start);
  if (prefix) return prefix[1];
  const ms = parseEventTime(start);
  if (ms === undefined) return "unscheduled";
  return new Date(ms).toISOString().slice(0, 10);
}

function formatWithIntl(date: Date, locale: string | undefined, options: Intl.DateTimeFormatOptions, fallback: string): string {
  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    return fallback;
  }
}

export function formatGroupLabel(dateKey: string, locale: string | undefined, noDateLabel: string): string {
  if (dateKey === "unscheduled") return noDateLabel;
  const ms = Date.parse(`${dateKey}T12:00:00Z`);
  return Number.isFinite(ms) ? formatWithIntl(new Date(ms), locale, { weekday: "short", year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }, dateKey) : dateKey;
}

function formatSingleTime(value: string, locale?: string): string {
  const ms = parseEventTime(value);
  if (ms === undefined) return value;
  if (!value.includes("T") && !value.includes(":")) return value;
  return formatWithIntl(new Date(ms), locale, { hour: "2-digit", minute: "2-digit" }, value);
}

export function formatEventTimeRange(start: string, end?: string, locale?: string): string {
  const startText = formatSingleTime(start, locale);
  if (!end) return startText;
  return `${startText} – ${formatSingleTime(end, locale)}`;
}

function compareEvents(a: CalendarEventItem, b: CalendarEventItem): number {
  const ta = parseEventTime(a.start) ?? Number.MAX_SAFE_INTEGER;
  const tb = parseEventTime(b.start) ?? Number.MAX_SAFE_INTEGER;
  if (ta !== tb) return ta - tb;
  return a.title.localeCompare(b.title);
}

export function sortAndGroupCalendarEvents(
  events: readonly CalendarEventItem[],
  options: { locale?: string; noDateLabel?: string } = {},
): CalendarEventGroup[] {
  const buckets = new Map<string, CalendarEventItem[]>();
  for (const event of events) {
    if (!event || typeof event.id !== "string" || typeof event.title !== "string") continue;
    const key = dateKeyOf(typeof event.start === "string" ? event.start : "");
    const list = buckets.get(key) ?? [];
    list.push(event);
    buckets.set(key, list);
  }
  const keys = Array.from(buckets.keys()).sort((a, b) => {
    if (a === "unscheduled") return 1;
    if (b === "unscheduled") return -1;
    return a.localeCompare(b);
  });
  const noDateLabel = options.noDateLabel ?? "Unscheduled";
  return keys.map((dateKey) => ({
    dateKey,
    label: formatGroupLabel(dateKey, options.locale, noDateLabel),
    events: (buckets.get(dateKey) ?? []).slice().sort(compareEvents),
  }));
}

export function nextCalendarFocusIndex(key: string, current: number, count: number): number | undefined {
  if (count <= 0) return undefined;
  switch (key) {
    case "ArrowDown":
      return (current + 1) % count;
    case "ArrowUp":
      return (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return undefined;
  }
}
