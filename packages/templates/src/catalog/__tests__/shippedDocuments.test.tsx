import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { UIDocumentRenderer, createThemeEngine, defaultLightTheme, validateUidlSemantic } from "@uidl-runtime/core";
import type { UIDLDocument, UIDLNode } from "@uidl-runtime/core";
import { buildClasses, repositoryRoot, scratchDirectory, stylesheetSource } from "~/test/shippedStylesheet";
import { unappliedStyle } from "~/test/unappliedStyle";
import { unreadProps } from "~/test/unreadProps";

/**
 * Every document this package ships is written in the runtime's vocabulary. The JSON schema
 * accepts any `type` and any prop, so a document can validate and still render as an empty
 * frame: the renderer leaves out a node whose type the registry does not hold, and a widget
 * ignores a prop it does not read. These checks hold each document to the default registry,
 * and to the stylesheet the package ships: the renderer drops a `style` key or value that it
 * does not take, and a class that `uidl-runtime/style.css` does not have does nothing. The
 * pattern catalog is held to the same style, though it is not in the gallery.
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

/** The pattern catalog of this package, and the reference application's copy of it. */
const patterns = ["packages/templates", "apps/reference"].flatMap((workspace) => {
  const directory = join(repositoryRoot, workspace, "src/catalog/patterns");
  return readdirSync(directory)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((file): [string, string] => [`${workspace} patterns/${file}`, join(directory, file)]);
});

/** A document's tree and definitions, or the nodes that a pattern file holds by name. */
function rootsOf(json: UIDLDocument | Record<string, UIDLNode>): UIDLNode[] {
  if (!("root" in json)) return Object.values(json);
  const document = json as UIDLDocument;
  return [document.root, ...(Object.values(document.definitions ?? {}) as UIDLNode[])];
}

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

const themeEngine = createThemeEngine(defaultLightTheme);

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

/**
 * What keeps its place or its width on every screen, and so leaves no room on a phone: a grid with
 * a fixed number of columns, and a side menu that has one width whatever the screen.
 */
function sameOnEveryScreen(document: UIDLDocument): string[] {
  const found: string[] = [];
  const visit = (node: UIDLNode) => {
    const columns = (node.props?.style as Record<string, unknown> | undefined)?.gridTemplateColumns;
    if (node.type === "GridView" && /^repeat\(\s*\d/.test(String(columns))) found.push(`${node.id}: ${columns}`);
    if (node.type === "Sidebar" && typeof node.style?.width === "string") found.push(`${node.id}: ${node.style.width}`);
    node.children?.forEach(visit);
    for (const slotNodes of Object.values(node.slots ?? {})) slotNodes.forEach(visit);
  };
  rootsOf(document).forEach(visit);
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
    expect(unreadProps(rootsOf(document))).toEqual([]);
  });

  it("uses only style that the runtime applies", () => {
    expect(unappliedStyle(rootsOf(document), shippedClasses)).toEqual([]);
  });

  it("lays out each Row and Column that sets a gap as flex or grid", () => {
    expect(gapsWithoutLayout(document)).toEqual([]);
  });

  it("fits its columns and its side menu to the screen", () => {
    // A slide is 960 pixels wide on every screen, so its two columns always have their room.
    const slide = document.id === "slide-deck" ? ["agenda-grid: repeat(2, minmax(0, 1fr))"] : [];
    expect(sameOnEveryScreen(document)).toEqual(slide);
  });

  it("renders every node and reports nothing to onError", () => {
    const onError = vi.fn();
    const { container } = render(<UIDocumentRenderer document={document} onError={onError} />);
    expect(onError.mock.calls.map(([report]) => `${report.code} ${report.nodeId ?? ""}: ${report.message}`)).toEqual([]);
    const shown = new Set(Array.from(container.querySelectorAll("[data-node-id]"), (element) => element.getAttribute("data-node-id")));
    expect(nodesOf(document).map((node) => node.id).filter((id) => !shown.has(id))).toEqual([]);
  });
});

describe.each(patterns)("%s", (_name, path) => {
  it("uses only style that the runtime applies", () => {
    const roots = rootsOf(JSON.parse(readFileSync(path, "utf8")));
    expect(roots.length).toBeGreaterThan(0);
    expect(unappliedStyle(roots, shippedClasses)).toEqual([]);
  });
});
