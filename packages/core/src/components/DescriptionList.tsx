import type { HTMLAttributes } from "react";
import { useRuntimeLocale, useRuntimeMessages } from "../i18n/runtimeMessagesContext";
import { cn } from "../utils/cn";
import { formatCellValue, type CellFormat } from "../utils/listCell";
import { Badge, type BadgeColor } from "./Badge";

export interface DescriptionItem {
  label: string;
  value?: unknown;
  /** Prints the value as a list cell of this format would. */
  format?: CellFormat;
  /** Shows the value as a badge of this colour, for a status. */
  color?: BadgeColor;
}

export interface DescriptionListProps extends HTMLAttributes<HTMLDListElement> {
  items?: DescriptionItem[];
  /** BCP 47 tag used to format date and numeric values. */
  locale?: string;
  /** ISO 4217 code used by `currency` values. */
  currency?: string;
}

const isBlank = (value: unknown) => value === undefined || value === null || value === "";

/** A record's facts as label and value pairs. An item without a value is left out. */
export function DescriptionList({ items = [], locale, currency, children: _children, ...props }: DescriptionListProps) {
  const messages = useRuntimeMessages();
  const runtimeLocale = useRuntimeLocale();
  const options = {
    locale: locale ?? runtimeLocale,
    currency,
    booleanLabels: { true: messages.booleanTrue, false: messages.booleanFalse },
  };
  return (
    <dl {...props} className={cn("uidl-facts", props.className)}>
      {items.filter((item) => !isBlank(item.value)).map((item, index) => {
        const text = formatCellValue(item.value, item.format, options);
        return (
          <div key={`${item.label}-${index}`} className="uidl-fact">
            <dt>{item.label}</dt>
            <dd>{item.color ? <Badge label={text} color={item.color} variant="pill" /> : text}</dd>
          </div>
        );
      })}
    </dl>
  );
}
