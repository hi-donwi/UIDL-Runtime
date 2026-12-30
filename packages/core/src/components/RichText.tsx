import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "../utils/cn";
import { parseRichTextBlocks, type RichTextBlock, type RichTextInline } from "./richTextParser";

export interface RichTextProps extends HTMLAttributes<HTMLDivElement> {
  value?: string | RichTextBlock[];
}

const H_SIZES = ["text-2xl", "text-xl", "text-lg", "text-base", "text-sm", "text-xs uppercase"];

function renderInline(inline: RichTextInline, key: number): ReactNode {
  if (inline.type === "bold") return <strong key={key} className="font-semibold">{inline.text}</strong>;
  if (inline.type === "italic") return <em key={key}>{inline.text}</em>;
  if (inline.type === "code") return <code key={key} className="rounded bg-gray-100 px-1 font-mono text-xs dark:bg-gray-800">{inline.text}</code>;
  if (inline.type === "link") return <a key={key} href={inline.href} rel="noopener noreferrer" className="text-blue-700 underline dark:text-blue-400">{inline.text}</a>;
  return inline.text;
}

function renderBlock(block: RichTextBlock, index: number): ReactNode {
  if (block.type === "heading") {
    const Tag = `h${block.level}` as "h1";
    return <Tag key={index} className={`font-semibold ${H_SIZES[block.level - 1]}`}>{block.inlines.map(renderInline)}</Tag>;
  }
  if (block.type === "list") {
    const ListTag = block.ordered ? "ol" : "ul";
    return (
      <ListTag key={index} className={cn("pl-5", block.ordered ? "list-decimal" : "list-disc")}>
        {block.items.map((item, i) => <li key={i}>{item.map(renderInline)}</li>)}
      </ListTag>
    );
  }
  return <p key={index}>{block.inlines.map(renderInline)}</p>;
}

/** Strictly sanitized rich text renderer. Never uses dangerouslySetInnerHTML. */
export function RichText({ value, className, ...props }: RichTextProps) {
  return (
    <div {...props} className={cn("space-y-2 text-sm text-gray-800 dark:text-gray-200", className)}>
      {parseRichTextBlocks(value).map(renderBlock)}
    </div>
  );
}
