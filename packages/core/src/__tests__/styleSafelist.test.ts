/**
 * `dist/style.css` is built from `style.css`, which imports Tailwind with `source(none)`: Tailwind
 * reads no source file, and a class ships only when `style.css` lists it in `@source inline(...)`.
 * A class that a widget writes into the DOM, or that a recipe writes into a document, does nothing
 * unless it is on that list.
 *
 * This builds the stylesheet twice: as it ships, and with the runtime's own code added as a source,
 * comments left out. A class that only the second build has is one the runtime writes and the
 * package does not ship.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildClasses, scratchDirectory, stylesheetSource } from "../test/shippedStylesheet";

const src = path.dirname(stylesheetSource);

/** The folders whose code writes class names into the DOM or into a document. */
const SOURCES = ["components", "compiler", "editor", "registry", "renderer", "utils"];

/** Words in that code that Tailwind reads as a utility, though no element is given them as a class. */
const NOT_CLASSES = new Map<string, string>([
  ["container", "a property name, such as the `container` option of resolveContainerStyles"],
  ["filter", "Array.prototype.filter, and the name of an icon"],
  ["resize", "the window event that the row-action menu and a windowed table listen to"],
  ["shadow", "a StyleIntent key, in StylePanel's field list and in the landing recipe"],
  ["table", "the <table> element, and a key of a recipe's node ids"],
  ["transform", "the drag offset that LayerTree takes from useSortable"],
  ["transition", "the form recipe's state transition, and LayerTree's sortable transition"],
  ["visible", "a word in prop descriptions (registry/defaults.ts)"],
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : sourceFiles(file);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [file] : [];
  });
}

const printer = ts.createPrinter({ removeComments: true });

function withoutComments(file: string): string {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return printer.printFile(ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, false, kind));
}

describe("the shipped stylesheet", () => {
  let work = "";
  let shipped = new Set<string>();
  let scanned = new Set<string>();

  beforeAll(() => {
    work = scratchDirectory("style-safelist-");
    const stylesheet = readFileSync(stylesheetSource, "utf8");
    for (const [, file] of stylesheet.matchAll(/@import "\.\/([^"]+)"/g)) {
      writeFileSync(path.join(work, file), readFileSync(path.join(src, file), "utf8"));
    }
    for (const folder of SOURCES) {
      for (const file of sourceFiles(path.join(src, folder))) {
        const copy = path.join(work, "sources", path.relative(src, file));
        mkdirSync(path.dirname(copy), { recursive: true });
        writeFileSync(copy, withoutComments(file));
      }
    }
    writeFileSync(path.join(work, "shipped.css"), stylesheet);
    writeFileSync(path.join(work, "scanned.css"), `${stylesheet}\n@source "./sources";\n`);
    shipped = buildClasses(path.join(work, "shipped.css"), path.join(work, "shipped.out.css"));
    scanned = buildClasses(path.join(work, "scanned.css"), path.join(work, "scanned.out.css"));
  }, 180_000);

  afterAll(() => {
    if (work) rmSync(work, { recursive: true, force: true });
  });

  it("has every class that the runtime's own code writes", () => {
    const missing = [...scanned].filter((name) => !shipped.has(name) && !NOT_CLASSES.has(name)).sort();
    expect(missing).toEqual([]);
  });

  it("defines every row height that the code writes", () => {
    // Tailwind passes over a name that no rule defines, so neither build above has it.
    const named = SOURCES.flatMap((folder) => sourceFiles(path.join(src, folder)))
      .flatMap((file) => withoutComments(file).match(/\b(?:min-)?h-row-[a-z]+/g) ?? []);
    expect([...new Set(named)].filter((name) => !shipped.has(name))).toEqual([]);
  });

  it("lists as not a class only words that Tailwind still reads from that code", () => {
    const stale = [...NOT_CLASSES.keys()].filter((word) => !scanned.has(word) || shipped.has(word));
    expect(stale).toEqual([]);
  });
});
