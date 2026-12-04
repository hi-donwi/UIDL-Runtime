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
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const src = path.join(root, "packages/core/src");

/** The folders whose code writes class names into the DOM or into a document. */
const SOURCES = ["components", "compiler", "editor", "registry", "renderer"];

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

const ESCAPE = String.raw`\\[0-9a-fA-F]{1,6} ?|\\[^0-9a-fA-F]`;
const CLASS = new RegExp(String.raw`\.((?:${ESCAPE}|-?[A-Za-z_])(?:${ESCAPE}|[\w-])*)`, "g");

/** The class selectors of a stylesheet, unescaped (`hover\:bg-gray-100` is `hover:bg-gray-100`). */
function classesOf(css: string): Set<string> {
  const classes = new Set<string>();
  for (const [, name] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(CLASS)) {
    classes.add(name.replace(/\\([0-9a-fA-F]{1,6}) ?|\\(.)/g, (_, hex: string | undefined, char: string | undefined) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : char!)));
  }
  return classes;
}

function build(input: string): Set<string> {
  const output = `${input}.out`;
  execFileSync(path.join(root, "node_modules/.bin/tailwindcss"), ["-i", input, "-o", output], { cwd: root, stdio: "pipe" });
  return classesOf(readFileSync(output, "utf8"));
}

describe("the shipped stylesheet", () => {
  let work = "";
  let shipped = new Set<string>();
  let scanned = new Set<string>();

  beforeAll(() => {
    // Inside the repository, so that `@import "tailwindcss"` resolves from its node_modules.
    mkdirSync(path.join(root, "node_modules/.cache"), { recursive: true });
    work = mkdtempSync(path.join(root, "node_modules/.cache/style-safelist-"));
    const stylesheet = readFileSync(path.join(src, "style.css"), "utf8");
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
    shipped = build(path.join(work, "shipped.css"));
    scanned = build(path.join(work, "scanned.css"));
  }, 180_000);

  afterAll(() => {
    if (work) rmSync(work, { recursive: true, force: true });
  });

  it("has every class that the runtime's own code writes", () => {
    const missing = [...scanned].filter((name) => !shipped.has(name) && !NOT_CLASSES.has(name)).sort();
    expect(missing).toEqual([]);
  });

  it("lists as not a class only words that Tailwind still reads from that code", () => {
    const stale = [...NOT_CLASSES.keys()].filter((word) => !scanned.has(word) || shipped.has(word));
    expect(stale).toEqual([]);
  });
});
