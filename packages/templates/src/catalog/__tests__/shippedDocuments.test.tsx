import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { UIDocumentRenderer, createThemeEngine, defaultLightTheme, defaultRegistry, validateUidlSemantic } from "@uidl-runtime/core";
import type { UIDLDocument, UIDLNode } from "@uidl-runtime/core";
import { StyleIntentSchema } from "~/schemas/theme";
import { buildClasses, scratchDirectory, stylesheetSource } from "~/test/shippedStylesheet";

/**
 * Every document this package ships is written in the runtime's vocabulary. The JSON schema
 * accepts any `type` and any prop, so a document can validate and still render as an empty
 * frame: the renderer leaves out a node whose type the registry does not hold, and a widget
 * ignores a prop it does not read. These checks hold each document to the default registry,
 * and to the stylesheet the package ships: the renderer drops a `style` key that StyleIntent
 * does not have, and a class that `uidl-runtime/style.css` does not have does nothing.
 */

const here = dirname(fileURLToPath(import.meta.url));
const galleryDir = resolve(here, "../gallery");
const documentsDir = resolve(here, "../../documents");

const manifest = JSON.parse(readFileSync(join(galleryDir, "gallery.json"), "utf8")) as {
  entries: Array<{ id: string; locales: Record<string, string> }>;
};

/** Each shipped document once, by its path: a gallery locale can point into `documents/`. */
const shipped = new Map<string, string>();
for (const entry of manifest.entries) {
  for (const [lang, file] of Object.entries(entry.locales)) {
    const path = join(galleryDir, file);
    if (![...shipped.values()].includes(path)) shipped.set(`gallery ${entry.id} (${lang})`, path);
  }
}
for (const file of readdirSync(documentsDir).filter((f) => f.endsWith(".json")).sort()) {
  const path = join(documentsDir, file);
  if (![...shipped.values()].includes(path)) shipped.set(`documents/${file}`, path);
}

/** Props the renderer reads for every widget, whatever the widget declares. */
const RENDERER_PROPS = new Set(["className", "style"]);

/**
 * The nodes a render without a session shows. A node with a `visibility` condition is left
 * out, and everything inside it: whether it shows is the document's to decide (a permission,
 * a breakpoint), not a sign that the runtime could not render it.
 */
function nodesOf(document: UIDLDocument): UIDLNode[] {
  const nodes: UIDLNode[] = [];
  const visit = (node: UIDLNode) => {
    if (node.visibility) return;
    nodes.push(node);
    node.children?.forEach(visit);
    for (const slotNodes of Object.values(node.slots ?? {})) slotNodes.forEach(visit);
  };
  visit(document.root);
  return nodes;
}

function undeclaredProps(document: UIDLDocument): string[] {
  const found: string[] = [];
  const definitions = Object.values(document.definitions ?? {}) as UIDLNode[];
  const visit = (node: UIDLNode) => {
    const widget = node.type === "custom" ? undefined : defaultRegistry.get(node.type);
    if (widget) {
      const declared = new Set((widget.propDescriptors ?? []).map((descriptor) => descriptor.name));
      for (const name of Object.keys(node.props ?? {})) {
        if (!declared.has(name) && !RENDERER_PROPS.has(name)) found.push(`${node.id}: ${node.type} does not read "${name}"`);
      }
    }
    node.children?.forEach(visit);
    for (const slotNodes of Object.values(node.slots ?? {})) slotNodes.forEach(visit);
  };
  visit(document.root);
  definitions.forEach(visit);
  return found;
}

/** The fields of StyleIntent, the only `style` keys the renderer reads. */
const STYLE_KEYS = new Set(Object.keys(StyleIntentSchema.shape));
const themeEngine = createThemeEngine(defaultLightTheme);

/**
 * Style that does nothing: a `style` key that is not a StyleIntent field, and a class that a
 * node's `style` or `className` comes to and the shipped stylesheet does not have, such as a
 * hex colour where a theme token belongs. CSS that StyleIntent has no field for goes in
 * `props.style`, which the renderer sets on the element as it is.
 */
function unappliedStyle(document: UIDLDocument, shippedClasses: Set<string>): string[] {
  const found: string[] = [];
  const definitions = Object.values(document.definitions ?? {}) as UIDLNode[];
  const visit = (node: UIDLNode) => {
    const style = (node.style ?? {}) as Record<string, unknown>;
    for (const key of Object.keys(style)) {
      if (!STYLE_KEYS.has(key)) found.push(`${node.id}: style has no field "${key}"`);
    }
    const classes = [themeEngine.resolveStyleIntent(style as never), node.props?.className]
      .filter((value): value is string => typeof value === "string")
      .flatMap((value) => value.split(/\s+/))
      .filter(Boolean);
    for (const name of classes) {
      if (!shippedClasses.has(name)) found.push(`${node.id}: the stylesheet has no class "${name}"`);
    }
    node.children?.forEach(visit);
    for (const slotNodes of Object.values(node.slots ?? {})) slotNodes.forEach(visit);
  };
  visit(document.root);
  definitions.forEach(visit);
  return found;
}

/** The displays a class can give a Row or Column: under the first, `gap` spaces nothing. */
const BLOCK_DISPLAYS = /^(block|inline-block|inline|flow-root|contents|list-item|table)$/;
const OTHER_DISPLAYS = /^(flex|inline-flex|grid|inline-grid|hidden)$/;

/**
 * Row and Column lay out as flex unless a document gives them another display (ADR-0023). One
 * that sets a gap and a block or inline display spaces nothing with it.
 */
function gapsWithoutLayout(document: UIDLDocument): string[] {
  const found: string[] = [];
  const definitions = Object.values(document.definitions ?? {}) as UIDLNode[];
  const visit = (node: UIDLNode) => {
    if (node.type === "Row" || node.type === "Column") {
      const classes = [themeEngine.resolveStyleIntent((node.style ?? {}) as never), node.props?.className]
        .filter((value): value is string => typeof value === "string")
        .flatMap((value) => value.split(/\s+/));
      const inline = (node.props?.style ?? {}) as Record<string, unknown>;
      const gap = classes.some((name) => name.startsWith("gap-")) || inline.gap !== undefined;
      const displays = classes.filter((name) => BLOCK_DISPLAYS.test(name) || OTHER_DISPLAYS.test(name));
      const display = inline.display !== undefined ? String(inline.display) : displays.pop();
      if (gap && display !== undefined && BLOCK_DISPLAYS.test(display)) {
        found.push(`${node.id}: a ${node.type} with a gap and a ${display} display`);
      }
    }
    node.children?.forEach(visit);
    for (const slotNodes of Object.values(node.slots ?? {})) slotNodes.forEach(visit);
  };
  visit(document.root);
  definitions.forEach(visit);
  return found;
}

let work = "";
let shippedClasses = new Set<string>();

beforeAll(() => {
  work = scratchDirectory("shipped-documents-");
  shippedClasses = buildClasses(stylesheetSource, join(work, "style.css"));
}, 180_000);

afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true });
});

describe.each([...shipped])("%s", (_name, path) => {
  const document = JSON.parse(readFileSync(path, "utf8")) as UIDLDocument;

  it("passes the strict semantic validator", () => {
    const { issues } = validateUidlSemantic(document, { strictComponents: true });
    expect(issues.map((issue) => `${issue.code} ${issue.nodeId ?? issue.path ?? ""}: ${issue.message}`)).toEqual([]);
  });

  it("gives each widget only props that it reads", () => {
    expect(undeclaredProps(document)).toEqual([]);
  });

  it("uses only style that the runtime applies", () => {
    expect(unappliedStyle(document, shippedClasses)).toEqual([]);
  });

  it("lays out each Row and Column that sets a gap as flex or grid", () => {
    expect(gapsWithoutLayout(document)).toEqual([]);
  });

  it("renders every node and reports nothing to onError", () => {
    const onError = vi.fn();
    const { container } = render(<UIDocumentRenderer document={document} onError={onError} />);
    expect(onError.mock.calls.map(([report]) => `${report.code} ${report.nodeId ?? ""}: ${report.message}`)).toEqual([]);
    const shown = new Set(Array.from(container.querySelectorAll("[data-node-id]"), (element) => element.getAttribute("data-node-id")));
    expect(nodesOf(document).map((node) => node.id).filter((id) => !shown.has(id))).toEqual([]);
  });
});
