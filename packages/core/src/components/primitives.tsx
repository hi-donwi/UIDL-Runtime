import { useEffect, useMemo, useRef, useState, isValidElement } from "react";
import type {
  ReactNode,
  HTMLAttributes,
  CSSProperties,
} from "react";
import { cn } from "../utils/cn";
import { formatCellValue, type CellFormat } from "../utils/listCell";
import { Icon } from "./icons";
import { useElementWidth } from "../hooks/useElementWidth";
import { MeridianBarChart, MeridianDonutChart, MeridianLineChart } from "./charts";
import { MERIDIAN_DONUT_COLORS, MERIDIAN_SERIES_COLORS } from "../utils/chart";
import { useRuntimeMessages } from "../i18n/runtimeMessagesContext";
import { overlayMotionClasses, useOverlayBehavior, useOverlayPresence } from "./overlayBehavior";

/*
 * Widget styling follows one token vocabulary — the per-component
 * comments name the file each rule set comes from. The palette, 13px type scale and row
 * heights those classes resolve against live in src/meridian-theme.css.
 *
 * Every default here is overridable from a document's `style` intent: RenderNode passes the
 * resolved intent classes in via `className`, and `cn`'s twMerge drops whichever built-in
 * class conflicts.
 */

export interface ContainerProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
  container?: "full" | "constrained" | "narrow" | "prose";
  maxWidth?: string;
  padding?: "none" | "compact" | "standard" | "responsive" | "spacious" | string;
  centered?: boolean;
}

export function resolveContainerStyles(options?: {
  container?: "full" | "constrained" | "narrow" | "prose";
  maxWidth?: string;
  padding?: "none" | "compact" | "standard" | "responsive" | "spacious" | string;
  centered?: boolean;
}): { className?: string; style?: CSSProperties } {
  if (!options) return {};
  const { container, maxWidth, padding, centered = true } = options;
  const classes: string[] = [];
  const style: CSSProperties = {};

  if (maxWidth) {
    style.maxWidth = maxWidth;
  } else if (container === "constrained") {
    style.maxWidth = "80rem";
    classes.push("max-w-7xl");
  } else if (container === "narrow") {
    style.maxWidth = "48rem";
    classes.push("max-w-3xl");
  } else if (container === "prose") {
    classes.push("max-w-prose");
  } else if (container === "full") {
    classes.push("w-full");
  }

  if (centered && (container || maxWidth)) {
    classes.push("mx-auto");
    style.marginLeft = "auto";
    style.marginRight = "auto";
  }

  if (padding === "responsive") {
    style.padding = "clamp(1.25rem, 3vw, 2.5rem)";
    classes.push("px-4 sm:px-6 lg:px-8 py-6");
  } else if (padding === "compact") {
    classes.push("p-3");
  } else if (padding === "standard") {
    classes.push("p-6");
  } else if (padding === "spacious") {
    classes.push("p-10");
  } else if (padding === "none") {
    classes.push("p-0");
  } else if (typeof padding === "string" && padding) {
    if (padding.startsWith("p-") || padding.startsWith("px-")) {
      classes.push(padding);
    } else {
      style.padding = padding;
    }
  }

  return {
    className: classes.length > 0 ? classes.join(" ") : undefined,
    style: Object.keys(style).length > 0 ? style : undefined,
  };
}

export function Container({
  children,
  container,
  maxWidth,
  padding,
  centered,
  className,
  style,
  ...props
}: ContainerProps) {
  const layout = resolveContainerStyles({ container, maxWidth, padding, centered });
  return (
    <div
      {...props}
      className={cn(layout.className, className)}
      style={{ ...layout.style, ...style }}
    >
      {children}
    </div>
  );
}

export interface RowProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
}

/**
 * A flex row (ADR-0023). A display or direction the document gives it wins: `grid` or `hidden`
 * replaces `flex`, and `flex-col` replaces `flex-row`.
 */
export function Row({ children, className, ...props }: RowProps) {
  return <div {...props} className={cn("flex flex-row", className)}>{children}</div>;
}

export interface ColumnProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
}

/**
 * A flex column (ADR-0023). It stretches its children across its width, as a block stretched
 * block children; a document's own display or direction wins, as on a Row.
 */
export function Column({ children, className, ...props }: ColumnProps) {
  return <div {...props} className={cn("flex flex-col", className)}>{children}</div>;
}

export interface StackProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
}

export function Stack({ children, ...props }: StackProps) {
  return <div {...props}>{children}</div>;
}

export type SpacerProps = HTMLAttributes<HTMLDivElement>;

/**
 * Takes the free space of a flex Row or Column, and keeps a height or width the document gives it
 * (ADR-0023). `flex-1` would set flex-basis 0, which ignores that size.
 */
export function Spacer(props: SpacerProps) {
  return <div {...props} className={cn("flex-auto", props.className)} />;
}

export type DividerProps = HTMLAttributes<HTMLHRElement>;

/** Meridian separates every list row and dashboard section with a 1px gray-200 rule. */
export function Divider({ children: _children, ...props }: DividerProps) {
  return <hr {...props} className={cn("border-t border-gray-200 dark:border-gray-800", props.className)} />;
}

export interface TextProps extends HTMLAttributes<HTMLParagraphElement> {
  value?: string;
  /**
   * Render as `<h1>`…`<h6>` instead of `<p>`. Meridian's page and form titles are real headings
   * (PageHeader's `<h1>`, FormHeader's `<h1>`, Sidebar's `<h6>`), and a document
   * that titles a page needs the same landmark rather than a styled paragraph.
   */
  heading?: 1 | 2 | 3 | 4 | 5 | 6;
  /**
   * Print a bound numeric/date value the way a list cell would. A list's summary figures are
   * the same money as the column they total, so they have to read the same way — an aggregate
   * bound straight into a Text otherwise renders the raw `1500000`.
   */
  format?: CellFormat;
  /** BCP 47 tag used when `format` is set. */
  locale?: string;
  /** ISO 4217 code used when `format` is `currency`. */
  currency?: string;
}

export function Text({ value, heading, format, locale, currency, ...props }: TextProps) {
  let printed: ReactNode = value as ReactNode;
  if (format) {
    printed = formatCellValue(value, format, {
      ...(locale ? { locale } : {}),
      ...(currency ? { currency } : {}),
    });
  } else if (value !== null && typeof value === "object" && !isValidElement(value)) {
    const obj = value as Record<string, unknown>;
    printed = typeof obj.message === "string" && obj.message
      ? obj.message
      : typeof obj.code === "string" && obj.code
        ? obj.code
        : JSON.stringify(obj);
  }
  if (heading) {
    const Tag = `h${heading}` as "h1";
    return <Tag {...props}>{printed}</Tag>;
  }
  return <p {...props}>{printed}</p>;
}

export interface ImageProps extends HTMLAttributes<HTMLImageElement> {
  src?: string;
  alt?: string;
}

export function Image({ src, alt, children: _children, ...props }: ImageProps) {
  return <img src={src} alt={alt} {...props} />;
}

export { Button, type ButtonConfirm, type ButtonProps } from "./ConfirmButton";
export type { ButtonVariant } from "./Button";
export { Badge, type BadgeColor, type BadgeProps } from "./Badge";
export { TextField, type TextInputType, type TextFieldProps } from "./controls/TextField";
export { Checkbox, type CheckboxProps } from "./controls/Checkbox";
export { Switch, type SwitchProps } from "./controls/Switch";

export interface SliderProps extends HTMLAttributes<HTMLInputElement> {
  value?: number;
  min?: number;
  max?: number;
}

export function Slider({ value = 0, min = 0, max = 100, children: _children, ...props }: SliderProps) {
  return (
    <input
      type="range"
      value={value}
      min={min}
      max={max}
      {...props}
      style={{ accentColor: "#33A1FF", ...(props.style ?? {}) }}
      className={cn("vb-slider w-full cursor-pointer", props.className)}
    />
  );
}

export { Select, type SelectOption, type SelectProps } from "./controls/Select";
export { Textarea, type TextareaProps } from "./controls/Textarea";
export { RadioGroup, type RadioOption, type RadioGroupProps } from "./controls/RadioGroup";

export interface FormProps extends HTMLAttributes<HTMLFormElement> {
  children?: ReactNode;
}

export function Form({ children, onSubmit, ...props }: FormProps) {
  return (
    <form
      {...props}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit?.(event);
      }}
    >
      {children}
    </form>
  );
}

export interface ListViewProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
}

export function ListView({ children, ...props }: ListViewProps) {
  return <div {...props}>{children}</div>;
}

export interface GridViewProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
}

export function GridView({ children, ...props }: GridViewProps) {
  return <div {...props}>{children}</div>;
}

export { DataTable, type DataTableProps, type DataTableColumn, type DataTableBreakpoint, type DataTableAction, type DataTableActionPresentation } from "./table/DataTable";
export { PageBar, type PageBarProps } from "./table/Paginator";
export { Dialog, type DialogProps } from "./Dialog";

export interface ChartSeries {
  key: string;
  label?: string;
  color?: string;
}

export interface ChartProps extends HTMLAttributes<HTMLDivElement> {
  title?: string;
  dataSource?: string;
  chartType?: "bar" | "line" | "donut" | "area";
  rows?: Array<Record<string, unknown>>;
  xKey?: string;
  yKey?: string;
  series?: ChartSeries[];
  emptyMessage?: string;
  /** Meridian's dashboard sections pair the title with a period/filter control on the end edge. */
  action?: ReactNode;
  /** Donut only — the label inside the hole (Meridian: "Total Spending"). */
  totalLabel?: string;
  /**
   * Drawn height in px for bar/line charts. Meridian's dashboard charts all land near 235px
   * regardless of column width, because each call site picks an aspect ratio to make that
   * true; here the ratio is derived from the measured width and this height instead.
   */
  height?: number;
}

/**
 * {Cashflow,ProfitAndLoss,Expenses}.
 *
 * A Meridian dashboard widget is a `p-4` region on the page — no card, no border of its own
 * (the neighbouring section supplies a `border-e`/`hr`) — made of `SectionHeader`
 * (`flex items-baseline justify-between`, `font-semibold text-base`), an optional inline
 * legend, and the SVG chart. Donuts sit beside their legend at half width each, which is how
 * Top Expenses is laid out.
 */
export function Chart({
  title,
  dataSource: _dataSource,
  chartType = "bar",
  rows = [],
  xKey = "label",
  yKey = "value",
  series,
  emptyMessage,
  action,
  totalLabel,
  height = 235,
  ...props
}: ChartProps) {
  const messages = useRuntimeMessages();
  const [containerRef, containerWidth] = useElementWidth<HTMLElement>();
  const activeSeries = useMemo<ChartSeries[]>(
    () => (series?.length ? series : [{ key: yKey, label: title ?? yKey }]),
    [series, yKey, title],
  );
  const isDonut = chartType === "donut";

  const seriesColors = activeSeries.map(
    (item, index) => item.color ?? MERIDIAN_SERIES_COLORS[index % MERIDIAN_SERIES_COLORS.length],
  );
  const xLabels = rows.map((row) => formatCell(row[xKey]));
  const points = activeSeries.map((item) => rows.map((row) => Number(row[item.key] ?? 0)));

  // Fall back to Meridian's Cashflow ratio until the first measurement lands.
  const aspectRatio = containerWidth > 0 ? Math.max(containerWidth / height, 1) : 4.15;

  return (
    <section ref={containerRef} {...props} className={cn("flex flex-col", props.className)}>
      {(title || action || (!isDonut && activeSeries.length > 1)) && (
        <div className="flex items-baseline justify-between gap-4 text-gray-900 dark:text-white">
          {title && <span className="text-base font-semibold">{title}</span>}
          {!isDonut && activeSeries.length > 1 && (
            <div className="flex gap-8 text-base">
              {activeSeries.map((item, index) => (
                <div key={item.key} className="flex items-center gap-2">
                  <span
                    className="inline-block h-3 w-3 rounded-sm"
                    style={{ backgroundColor: seriesColors[index] }}
                  />
                  <span className="text-gray-900 dark:text-gray-25">{item.label ?? item.key}</span>
                </div>
              ))}
            </div>
          )}
          {action}
        </div>
      )}

      {rows.length === 0 ? (
        <div className="flex-center my-20 h-full w-full flex-1">
          <span className="text-base text-gray-600 dark:text-gray-500">{emptyMessage ?? messages.chartEmpty}</span>
        </div>
      ) : isDonut ? (
        <div className="relative flex">
          <div className="flex w-1/2 flex-col justify-center gap-4 dark:text-gray-25">
            {rows.map((row, index) => (
              <div key={String(row[xKey] ?? index)} className="flex items-center text-sm">
                <span
                  className="h-3 w-3 flex-shrink-0 rounded-sm"
                  style={{ backgroundColor: MERIDIAN_DONUT_COLORS[index % MERIDIAN_DONUT_COLORS.length] }}
                />
                <p className="no-scrollbar ms-2 w-28 overflow-x-auto whitespace-nowrap">{formatCell(row[xKey])}</p>
                <p className="ms-auto flex-shrink-0 whitespace-nowrap">{formatCell(row[yKey])}</p>
              </div>
            ))}
          </div>
          <MeridianDonutChart
            className="my-auto w-1/2"
            ariaLabel={title ?? "donut chart"}
            totalLabel={totalLabel}
            offsetX={3}
            thickness={10}
            textOffsetX={6.5}
            sectors={rows.map((row, index) => ({
              color: MERIDIAN_DONUT_COLORS[index % MERIDIAN_DONUT_COLORS.length],
              value: Number(row[yKey] ?? 0),
              label: formatCell(row[xKey]),
            }))}
          />
        </div>
      ) : chartType === "bar" ? (
        <MeridianBarChart
          className="mt-4"
          ariaLabel={title ?? "bar chart"}
          points={points}
          xLabels={xLabels}
          colors={seriesColors}
          aspectRatio={aspectRatio}
        />
      ) : (
        <MeridianLineChart
          className="mt-4"
          ariaLabel={title ?? "line chart"}
          points={points}
          xLabels={xLabels}
          colors={seriesColors}
          aspectRatio={aspectRatio}
        />
      )}
    </section>
  );
}

export interface KanbanColumn {
  id: string;
  title: string;
  color?: string;
}

export interface KanbanCardItem {
  id: string;
  columnId: string;
  title: string;
  subtitle?: string;
  value?: string | number;
  badge?: string;
  route?: string;
  meta?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface KanbanBoardProps extends HTMLAttributes<HTMLDivElement> {
  title?: string;
  badge?: string;
  dataSource?: string;
  columns?: KanbanColumn[];
  rows?: KanbanCardItem[];
  emptyMessage?: string;
  onCardClick?: (card: KanbanCardItem) => void;
}

export function KanbanBoard({
  title,
  badge,
  dataSource: _dataSource,
  columns = [],
  rows = [],
  emptyMessage,
  onCardClick,
  ...props
}: KanbanBoardProps) {
  const messages = useRuntimeMessages();
  return (
    /*
     * Kanban is a Pipeline CRM surface rather than a Meridian one, so there is no upstream class
     * list to copy — it is rebuilt in the same visual language instead: flat gray-25 columns,
     * hairline gray-200 dividers, `rounded` cards and no drop shadows.
     */
    <section {...props} className={cn("flex flex-col p-4", props.className)}>
      {title && (
        <div className="mb-4 flex items-baseline justify-between">
          <h3 className="text-base font-semibold text-gray-900 dark:text-white">{title}</h3>
          <span className="text-sm font-medium text-gray-500 dark:text-gray-400">{badge ?? `${rows.length} records`}</span>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 md:grid-flow-col md:auto-cols-fr">
        {columns.map((col) => {
          const colCards = rows.filter((r) => r.columnId === col.id);
          return (
            <div key={col.id} className="flex flex-col rounded-md border border-gray-200 bg-gray-25 p-3 dark:border-gray-800 dark:bg-gray-890">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {col.color && (
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: col.color }} />
                  )}
                  <span className="text-xs font-semibold uppercase tracking-wider text-gray-700 dark:text-gray-300">{col.title}</span>
                </div>
                <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                  {colCards.length}
                </span>
              </div>
              <div className="flex flex-1 flex-col gap-2 overflow-y-auto">
                {colCards.length === 0 ? (
                  <div className="py-6 text-center text-sm text-gray-600 dark:text-gray-500">{emptyMessage ?? messages.kanbanEmpty}</div>
                ) : (
                  colCards.map((card) => (
                    <div
                      key={card.id}
                      onClick={() => onCardClick?.(card)}
                      className={cn(
                        "rounded-md border border-gray-200 bg-white p-3 transition-colors hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-875 dark:hover:bg-gray-850",
                        card.route || onCardClick ? "cursor-pointer" : ""
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{card.title}</span>
                        {card.badge && (
                          <span className="pill flex-shrink-0 bg-gray-200 font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-200">
                            {card.badge}
                          </span>
                        )}
                      </div>
                      {card.subtitle && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{card.subtitle}</p>}
                      {card.value !== undefined && (
                        <p className="mt-2 text-sm font-semibold text-gray-900 dark:text-gray-25">{String(card.value)}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export interface TreeNodeItem {
  id: string;
  label: string;
  value?: string | number;
  badge?: string;
  subtitle?: string;
  defaultExpanded?: boolean;
  children?: TreeNodeItem[];
  route?: string;
  [key: string]: unknown;
}

export interface TreeViewProps extends HTMLAttributes<HTMLDivElement> {
  title?: string;
  dataSource?: string;
  items?: TreeNodeItem[];
  rows?: TreeNodeItem[];
  emptyMessage?: string;
  onNodeClick?: (node: TreeNodeItem) => void;
}

function TreeNode({
  node,
  level = 0,
  onNodeClick,
}: {
  node: TreeNodeItem;
  level?: number;
  onNodeClick?: (node: TreeNodeItem) => void;
}) {
  const [expanded, setExpanded] = useState(node.defaultExpanded ?? true);
  const hasChildren = Boolean(node.children && node.children.length > 0);

  return (
    <div className="flex flex-col">
      <div
        className={cn(
          // pages/ChartOfAccounts: rows are `h-row-mid + 1px` tall,
          // indented by `calc(1rem + 2rem * level)`, divided by a border rather than nested
          // in a bordered box, and the root level is one step larger (`text-lg`).
          "flex flex-shrink-0 items-center justify-between border-b border-gray-200 pe-4 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-890",
          level === 0 ? "text-lg" : "text-base",
          node.route || onNodeClick ? "cursor-pointer" : ""
        )}
        style={{ height: "calc(var(--h-row-mid) + 1px)", paddingLeft: `calc(1rem + 2rem * ${level})` }}
        onClick={() => {
          if (hasChildren) {
            setExpanded(!expanded);
          }
          onNodeClick?.(node);
        }}
      >
        <div className="flex items-center gap-2">
          <span className="w-3 text-center text-xs text-gray-500 dark:text-gray-600">
            {hasChildren ? (expanded ? "▾" : "▸") : ""}
          </span>
          <span className={cn("text-gray-900 dark:text-gray-25", level === 0 && "font-semibold")}>{node.label}</span>
          {node.subtitle && <span className="text-sm text-gray-600 dark:text-gray-500">({node.subtitle})</span>}
        </div>
        <div className="flex items-center gap-3">
          {node.badge && (
            <span className="pill bg-gray-200 font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-200">
              {node.badge}
            </span>
          )}
          {node.value !== undefined && (
            <span className="text-base text-gray-900 dark:text-gray-25">{String(node.value)}</span>
          )}
        </div>
      </div>
      {hasChildren && expanded && (
        <div className="flex flex-col">
          {node.children!.map((child) => (
            <TreeNode key={child.id} node={child} level={level + 1} onNodeClick={onNodeClick} />
          ))}
        </div>
      )}
    </div>
  );
}

export function TreeView({
  title,
  dataSource: _dataSource,
  items,
  rows,
  emptyMessage,
  onNodeClick,
  ...props
}: TreeViewProps) {
  const messages = useRuntimeMessages();
  const treeItems = items ?? rows ?? [];

  return (
    <section {...props} className={cn("flex flex-col text-base", props.className)}>
      {title && (
        <h3 className="h-row-mid flex flex-shrink-0 items-center border-b border-gray-200 px-4 text-base font-semibold text-gray-900 dark:border-gray-800 dark:text-white">
          {title}
        </h3>
      )}
      {treeItems.length === 0 ? (
        <div className="py-8 text-center text-base text-gray-600 dark:text-gray-500">{emptyMessage ?? messages.treeEmpty}</div>
      ) : (
        <div className="custom-scroll flex flex-col overflow-y-auto">
          {treeItems.map((item) => (
            <TreeNode key={item.id} node={item} level={0} onNodeClick={onNodeClick} />
          ))}
        </div>
      )}
    </section>
  );
}

function formatCell(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

export { Sidebar, type SidebarProps } from "./shell/Sidebar";
export { Navbar, Toolbar, type NavbarProps, type ToolbarProps } from "./shell/Bars";
export { DescriptionList, type DescriptionItem, type DescriptionListProps } from "./DescriptionList";

/*
 * Overlay chrome (roadmap step 5): Drawer/Panel are controlled overlays with real behavior —
 * escape-to-close, backdrop-click-to-close, and a minimal focus trap (Tab/Shift+Tab inside
 * the open container, focus moved in on open and restored on close). Deliberately NOT built
 * on the action-triggered Dialog/Snackbar path: per the roadmap, documents control these via
 * props bound to state (`open: { "$bind": "state.overlays.x" }`) and forward `onClose` to the
 * ActionInterpreter (a `setState` action), so multiple overlays coexist via the state-key
 * naming convention `state.overlays.<name>` (documented in the README).
 */

export type DrawerSize = "sm" | "md" | "lg" | "xl" | "full";

export interface DrawerProps extends HTMLAttributes<HTMLDivElement> {
  closeButton?: boolean;
  open?: boolean;
  onClose?: () => void;
  title?: string;
  /** Subtitle or helper description displayed under the title in the header. */
  subtitle?: string;
  /** Which screen edge the drawer slides from. Defaults to "right". */
  side?: "left" | "right" | "top" | "bottom";
  /** Size variant controlling drawer dimensions. Defaults to "md" for CRUD/forms, or "sm" (320px). */
  size?: DrawerSize;
  /** Show the dimming backdrop (click-to-close). Defaults to true. */
  backdrop?: boolean;
  /** Accessible name of the header close button. Defaults to the runtime `closeDrawer` message. */
  closeLabel?: string;
  /** Optional sticky footer content (e.g. Cancel and Submit buttons). */
  footer?: ReactNode;
  children?: ReactNode;
}

const DRAWER_SIZE_WIDTHS: Record<DrawerSize, string> = {
  sm: "w-80",
  md: "w-full max-w-md sm:w-[28rem]",
  lg: "w-full max-w-xl sm:w-[36rem]",
  xl: "w-full max-w-2xl sm:w-[48rem]",
  full: "w-full max-w-5xl",
};

const DRAWER_SIZE_HEIGHTS: Record<DrawerSize, string> = {
  sm: "h-80",
  md: "h-96",
  lg: "h-[32rem]",
  xl: "h-[40rem]",
  full: "h-screen",
};

function drawerSideClasses(side: NonNullable<DrawerProps["side"]>, size?: DrawerSize): string {
  if (side === "left") {
    const width = size ? DRAWER_SIZE_WIDTHS[size] : "w-80";
    return `inset-y-0 left-0 ${width} border-e`;
  }
  if (side === "right") {
    const width = size ? DRAWER_SIZE_WIDTHS[size] : "w-80";
    return `inset-y-0 right-0 ${width} border-s`;
  }
  if (side === "top") {
    const height = size ? DRAWER_SIZE_HEIGHTS[size] : "h-80";
    return `inset-x-0 top-0 ${height} border-b`;
  }
  const height = size ? DRAWER_SIZE_HEIGHTS[size] : "h-80";
  return `inset-x-0 bottom-0 ${height} border-t`;
}

/** Off-screen starting translate per drawer side — the slide always comes from the screen edge. */
const DRAWER_START_TRANSLATE: Record<NonNullable<DrawerProps["side"]>, string> = {
  left: "-translate-x-full",
  right: "translate-x-full",
  top: "-translate-y-full",
  bottom: "translate-y-full",
};

export function Drawer({ open, onClose, title, subtitle, side = "right", size, backdrop = true, closeButton = false, closeLabel, footer, children, ...props }: DrawerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const messages = useRuntimeMessages();
  // Engage the overlay behavior only while the overlay is actually in the DOM: mounting is
  // deferred by one commit (useOverlayPresence flips `mounted` after the first render), so
  // gating on `open` alone would run the effect before the container ref is attached.
  const { mounted, closing, entered } = useOverlayPresence(open);
  useOverlayBehavior(open && mounted, onClose, containerRef);

  if (!mounted) return null;

  const motion = overlayMotionClasses(closing);
  const atRest = !closing && entered;
  const translate = atRest ? "translate-x-0 translate-y-0" : DRAWER_START_TRANSLATE[side];
  const fade = atRest ? "opacity-100" : "opacity-0";

  return (
    <div className="meridian-overlay pointer-events-none fixed inset-0 z-50">
      {backdrop && (
        <div
          // Meridian's `.backdrop` (src/styles/index.css): 10% black plus a 2px blur, not a scrim.
          // The attribute is the stable hook for tests — the class list is presentation.
          data-overlay-backdrop=""
          className={cn("pointer-events-auto absolute inset-0 bg-black/10 backdrop-blur-[2px]", motion.fade, fade)}
          onClick={onClose}
        />
      )}
      <div
        ref={containerRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        {...props}
        className={cn(
          "pointer-events-auto fixed flex flex-col border-slate-200/80 bg-white shadow-md outline-none dark:border-gray-800 dark:bg-gray-890",
          motion.surface,
          drawerSideClasses(side, size),
          translate,
          closing && "pointer-events-none",
          props.className,
        )}
      >
        {(title || subtitle || closeButton) && (
          <div className="flex flex-shrink-0 items-center justify-between border-b border-slate-200/80 px-6 py-4 bg-slate-50/50 dark:bg-gray-875 dark:border-gray-800">
            <div className="flex flex-col pr-4 min-w-0">
              {title && (
                <h3 className="text-base font-semibold tracking-tight text-slate-900 truncate dark:text-slate-100">
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="mt-0.5 text-xs text-slate-500 line-clamp-2 dark:text-slate-400">
                  {subtitle}
                </p>
              )}
            </div>
            {closeButton && onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label={closeLabel || messages.closeDrawer}
                className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:hover:bg-gray-800 dark:hover:text-slate-200"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>
        )}
        <div className="custom-scroll flex-1 overflow-y-auto p-6 text-sm">{children}</div>
        {footer && (
          <div className="flex flex-shrink-0 items-center justify-end gap-3 border-t border-slate-200/80 bg-slate-50/50 px-6 py-3.5 dark:bg-gray-875 dark:border-gray-800">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  open?: boolean;
  onClose?: () => void;
  /** Show the dimming backdrop (click-to-close). Defaults to true. */
  backdrop?: boolean;
  children?: ReactNode;
}

export function Panel({ open, onClose, backdrop = true, children, ...props }: PanelProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Same deferral handling as Drawer — behavior engages only while the overlay is mounted.
  const { mounted, closing, entered } = useOverlayPresence(open);
  useOverlayBehavior(open && mounted, onClose, containerRef);

  if (!mounted) return null;

  const motion = overlayMotionClasses(closing);
  const atRest = !closing && entered;
  const fade = atRest ? "opacity-100" : "opacity-0";

  return (
    <div className="pointer-events-none fixed inset-0">
      {backdrop && (
        <div
          // Meridian's `.backdrop` (src/styles/index.css): 10% black plus a 2px blur, not a scrim.
          // The attribute is the stable hook for tests — the class list is presentation.
          data-overlay-backdrop=""
          className={cn("pointer-events-auto absolute inset-0 bg-black/10 backdrop-blur-[2px]", motion.fade, fade)}
          onClick={onClose}
        />
      )}
      <div
        ref={containerRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        {...props}
        className={cn(
          "meridian-overlay pointer-events-auto fixed inset-0 flex items-center justify-center",
          motion.fade,
          fade,
          closing && "pointer-events-none",
          props.className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

export interface PopoverProps extends HTMLAttributes<HTMLDivElement> {
  open?: boolean;
  onClose?: () => void;
  /** Which edge the panel hangs from. Meridian's FilterDropdown is `bottom-end`. */
  align?: "start" | "end";
  /** Accessible name of the panel. */
  label?: string;
  children?: ReactNode;
}

/**
 * Popover, as Meridian actually uses it: a panel anchored to
 * the control that opened it, not a centred modal.
 *
 * Deliberately *not* portalled. Meridian wraps trigger and panel in one `relative` element and
 * positions the panel absolutely inside it (ListView's FilterDropdown, the Create dropdown),
 * which needs no anchor math and keeps the panel inside the same stacking and shadow-root
 * context as its trigger. A document places this node next to its trigger inside a container
 * styled `position: relative`.
 *
 * Escape and click-outside close it through the same overlay stack the Drawer and Panel use, so
 * a popover opened above a drawer still closes in the right order.
 */
export function Popover({ open, onClose, align = "end", label, children, ...props }: PopoverProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  useOverlayBehavior(open, onClose, containerRef);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const target = event.target as Node | null;
      // The trigger is a sibling, so a click on it must not close-then-reopen: the trigger's
      // own handler toggles state, and closing here first would make it look inert.
      if (target && (container.contains(target) || container.parentElement?.contains(target))) return;
      onClose?.();
    };
    document.addEventListener("mousedown", onPointerDown, true);
    return () => document.removeEventListener("mousedown", onPointerDown, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-label={label}
      {...props}
      // The edge offset is an inline style, not a `start-0`/`end-0` utility: those are the only
      // logical-inset classes this bundle would need, Tailwind's scanner never emitted them, and
      // the panel silently fell back to its static position and hung off the right of the page.
      style={{ ...(align === "end" ? { insetInlineEnd: 0 } : { insetInlineStart: 0 }), ...props.style }}
      className={cn(
        "meridian-overlay absolute top-full z-20 mt-1 rounded-md border border-gray-200 bg-white shadow-lg dark:border-gray-800 dark:bg-gray-890",
        props.className,
      )}
    >
      {children}
    </div>
  );
}

export interface SnackbarProps extends HTMLAttributes<HTMLDivElement> {
  message?: string;
  duration?: number;
  onClose?: () => void;
  /** `error` for something that failed. Toasts read as confirmations otherwise. */
  tone?: "success" | "error";
  /** Leading outline icon. The default is a check, or an exclamation mark for an `error`. */
  iconName?: string;
}

export function Snackbar({ message, duration = 3000, onClose, tone, iconName, ...props }: SnackbarProps) {
  const failed = tone === "error";
  const icon = iconName ?? (failed ? "exclamation-circle" : "check-circle");
  useEffect(() => {
    if (!message || !onClose) return;
    const timer = setTimeout(onClose, duration);
    return () => clearTimeout(timer);
  }, [message, duration, onClose]);

  if (!message) return null;

  return (
    <div
      {...props}
      // A screen reader says at once that something failed, and a confirmation when it is quiet.
      role={failed ? "alert" : "status"}
      aria-live={failed ? "assertive" : "polite"}
      className={cn(
        // Toast + App's #toast-container: a 24rem
        // white card, bordered and rounded-lg, pinned to the bottom end edge (`mb-3 pe-6`).
        // A phone shows it at the top, away from the buttons at the end of a form. It holds
        // nothing to press, so a tap always reaches the control below it.
        "w-toast pointer-events-none fixed right-6 z-[100] top-3 md:top-auto md:bottom-3 flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-base text-gray-900 shadow-lg dark:border-gray-800 dark:bg-gray-850 dark:text-gray-25",
        props.className,
      )}
    >
      {icon && <Icon name={icon} className={cn("h-5 w-5 flex-shrink-0", failed ? "text-red-500" : "text-green-500")} />}
      <span className="min-w-0 flex-1">{message}</span>
    </div>
  );
}
