/**
 * The classes that `uidl-runtime/style.css` ships, for tests. That stylesheet imports Tailwind
 * with `source(none)` and generates only the classes it lists, so a test that needs to know
 * whether a class works builds it, as `build:css` does, and reads the class selectors of the
 * result.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

/** The source of `uidl-runtime/style.css`. */
export const stylesheetSource = path.join(repositoryRoot, "packages/core/src/style.css");

const ESCAPE = String.raw`\\[0-9a-fA-F]{1,6} ?|\\[^0-9a-fA-F]`;
const CLASS = new RegExp(String.raw`\.((?:${ESCAPE}|-?[A-Za-z_])(?:${ESCAPE}|[\w-])*)`, "g");

/** The class selectors of a stylesheet, unescaped (`hover\:bg-gray-100` is `hover:bg-gray-100`). */
export function classesOf(css: string): Set<string> {
  const classes = new Set<string>();
  for (const [, name] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(CLASS)) {
    classes.add(name.replace(/\\([0-9a-fA-F]{1,6}) ?|\\(.)/g, (_, hex: string | undefined, char: string | undefined) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : char!)));
  }
  return classes;
}

/**
 * A new directory under the repository's `node_modules/.cache`, so that a stylesheet copied
 * there still resolves `@import "tailwindcss"` from the repository's node_modules.
 */
export function scratchDirectory(prefix: string): string {
  mkdirSync(path.join(repositoryRoot, "node_modules/.cache"), { recursive: true });
  return mkdtempSync(path.join(repositoryRoot, "node_modules/.cache", prefix));
}

/** Builds `input` with the Tailwind CLI into `output`, and returns the classes of the result. */
export function buildClasses(input: string, output: string): Set<string> {
  execFileSync(path.join(repositoryRoot, "node_modules/.bin/tailwindcss"), ["-i", input, "-o", output], { cwd: repositoryRoot, stdio: "pipe" });
  return classesOf(readFileSync(output, "utf8"));
}
