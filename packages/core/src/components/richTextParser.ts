/** Safe, dependency-free rich text parser and URL sanitizer (never produces HTML). */
export type RichTextInline =
  | { type: "text"; text: string }
  | { type: "bold"; text: string }
  | { type: "italic"; text: string }
  | { type: "code"; text: string }
  | { type: "link"; text: string; href: string };

export type RichTextHeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type RichTextBlock =
  | { type: "heading"; level: RichTextHeadingLevel; inlines: RichTextInline[] }
  | { type: "paragraph"; inlines: RichTextInline[] }
  | { type: "list"; ordered: boolean; items: RichTextInline[][] };

const INLINE_RE = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\]\n]+)\]\(((?:\([^()]*\)|[^()\s])+)\)/g;
const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const UL_RE = /^[-*]\s+(.*)$/;
const OL_RE = /^\d+\.\s+(.*)$/;
const BAD_FRAG = /[<>"'`]/;
const INLINE_KINDS = new Set(["bold", "italic", "code", "text"]);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function hasCtrl(s: string): boolean {
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c <= 0x1f || c === 0x7f) return true;
  }
  return false;
}

/** Allows only https:, http:, single-slash relative paths, and #fragments without credentials. */
export function sanitizeRichTextUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const s = raw.trim();
  if (!s || hasCtrl(s)) return undefined;
  if (s[0] === "#") return BAD_FRAG.test(s) ? undefined : s;
  if (s[0] === "/") return s[1] === "/" || s.includes("\\") || BAD_FRAG.test(s) ? undefined : s;
  try {
    const u = new URL(s);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.href : undefined;
  } catch {
    return undefined;
  }
}

export function parseInlineTokens(input: string): RichTextInline[] {
  const out: RichTextInline[] = [];
  let pos = 0;
  INLINE_RE.lastIndex = 0;
  for (let m = INLINE_RE.exec(input); m; m = INLINE_RE.exec(input)) {
    if (m.index > pos) out.push({ type: "text", text: input.slice(pos, m.index) });
    if (m[1] !== undefined) out.push({ type: "code", text: m[1] });
    else if (m[2] !== undefined) out.push({ type: "bold", text: m[2] });
    else if (m[3] !== undefined) out.push({ type: "italic", text: m[3] });
    else {
      const href = sanitizeRichTextUrl(m[5]);
      out.push(href ? { type: "link", text: m[4], href } : { type: "text", text: m[4] });
    }
    pos = m.index + m[0].length;
  }
  if (pos < input.length) out.push({ type: "text", text: input.slice(pos) });
  return out;
}

function normInline(raw: unknown): RichTextInline | undefined {
  if (typeof raw === "string") return { type: "text", text: raw };
  if (!isObj(raw) || typeof raw.text !== "string") return undefined;
  const t = raw.type;
  if (typeof t === "string" && INLINE_KINDS.has(t)) return { type: t as "text" | "bold" | "italic" | "code", text: raw.text };
  if (t === "link") {
    const href = sanitizeRichTextUrl(raw.href);
    return href ? { type: "link", text: raw.text, href } : { type: "text", text: raw.text };
  }
  return { type: "text", text: raw.text };
}

const normInlines = (raw: unknown): RichTextInline[] =>
  typeof raw === "string" ? parseInlineTokens(raw) : Array.isArray(raw) ? raw.map(normInline).filter((n): n is RichTextInline => n !== undefined) : [];

function normBlock(raw: unknown): RichTextBlock | undefined {
  if (typeof raw === "string") return { type: "paragraph", inlines: parseInlineTokens(raw) };
  if (!isObj(raw)) return undefined;
  if (raw.type === "heading") {
    const level = typeof raw.level === "number" ? Math.min(6, Math.max(1, Math.trunc(raw.level))) : 2;
    return { type: "heading", level: level as RichTextHeadingLevel, inlines: normInlines(raw.inlines ?? raw.text) };
  }
  if (raw.type === "paragraph") return { type: "paragraph", inlines: normInlines(raw.inlines ?? raw.text) };
  if (raw.type === "list" && Array.isArray(raw.items)) return { type: "list", ordered: Boolean(raw.ordered), items: raw.items.map(normInlines) };
  return undefined;
}

function parseTextBlocks(src: string): RichTextBlock[] {
  const blocks: RichTextBlock[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: RichTextInline[][] } | null = null;
  const flush = (kind?: "p" | "l") => {
    if ((!kind || kind === "p") && para.length) { blocks.push({ type: "paragraph", inlines: parseInlineTokens(para.join(" ")) }); para = []; }
    if ((!kind || kind === "l") && list) { blocks.push({ type: "list", ordered: list.ordered, items: list.items }); list = null; }
  };
  for (const raw of src.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const h = HEADING_RE.exec(line);
    if (h) { flush(); blocks.push({ type: "heading", level: h[1].length as RichTextHeadingLevel, inlines: parseInlineTokens(h[2]) }); continue; }
    const ul = UL_RE.exec(line);
    const ol = ul ? null : OL_RE.exec(line);
    if (ul || ol) {
      flush("p");
      const ordered = Boolean(ol);
      if (!list || list.ordered !== ordered) { flush("l"); list = { ordered, items: [] }; }
      list.items.push(parseInlineTokens((ul ?? ol)![1]));
      continue;
    }
    flush("l");
    para.push(line);
  }
  flush();
  return blocks;
}

export const parseRichTextBlocks = (value: unknown): RichTextBlock[] =>
  typeof value === "string" ? parseTextBlocks(value) : Array.isArray(value) ? value.map(normBlock).filter((b): b is RichTextBlock => b !== undefined) : [];

export function richTextToPlainText(value: unknown): string {
  const join = (xs: readonly RichTextInline[]) => xs.map((n) => n.text).join("");
  return parseRichTextBlocks(value).map((b) => (b.type === "list" ? b.items.map(join).join("\n") : join(b.inlines))).join("\n");
}
