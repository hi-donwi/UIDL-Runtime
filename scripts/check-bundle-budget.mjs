// What an app bundles for what it imports from this package. Each case below is a small app
// that uses a few exports. Vite (Rolldown), Rollup and esbuild bundle it against the package as an
// app's bundler would: through the package's exports and its sideEffects field, React external,
// minified for production. Rollup is what Vite 7 and before bundle with. Each bundle must stay
// within the case's budget and must not contain the modules the case rules out.
//
// Usage: node scripts/check-bundle-budget.mjs [packageDir]
// packageDir defaults to this repository, which then needs a build (`pnpm run build`). The
// package smoke passes the packed package instead.
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const projectRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const packageDir = path.resolve(process.argv[2] ?? projectRoot);

// The bundlers are dev dependencies of this repository. Vite 8 bundles with Rolldown and takes
// esbuild only as an optional peer, so esbuild is declared, and resolved, on its own, and so are
// Rollup and the plugin through which it resolves packages as Vite 7 did.
const viteDir = realpathSync(path.join(projectRoot, "node_modules", "vite"));
const { build: viteBuild } = await import(pathToFileURL(createRequire(path.join(viteDir, "package.json")).resolve("vite")).href);
const requireFromProject = createRequire(path.join(projectRoot, "package.json"));
const esbuild = requireFromProject("esbuild");
const { rollup } = requireFromProject("rollup");
const { nodeResolve } = requireFromProject("@rollup/plugin-node-resolve");

const KB = 1024;
const isReact = (id) => /^react(-dom)?(\/|$)/.test(id);
const isZod = (id) => /[\\/]zod[\\/]/.test(id) || id === "zod" || id.startsWith("zod/");
const ZOD = { name: "zod", test: isZod };
const REACT = { name: "React", test: isReact };
// zod is a dependency of the package: an app's bundler resolves it, so that an app that uses
// zod itself keeps one copy. A copy built into the package's own files cannot be shared.
const packageFiles = realpathSync(path.join(packageDir, "dist")) + path.sep;
const ZOD_COPY = { name: "a copy of zod built into the package", test: (id) => isZod(id) && id.startsWith(packageFiles) };

// Budgets are minified bytes, a little above what each case bundles today, so that a change that
// makes an app pay for code it does not use fails here and becomes a decision, not a drift. A
// change that has to grow a case raises its budget in the same commit.
const CASES = [
  // The store is a zustand hook, so it imports React (external, not bundled).
  { name: "the state store", imports: ["createDocumentState"], budget: 4 * KB, without: [ZOD] },
  { name: "theme tokens", imports: ["themeToCssVariables", "defaultLightTheme"], budget: 10 * KB, without: [ZOD, REACT] },
  { name: "a recipe, from the root entry", imports: ["compileFormPage"], budget: 18 * KB, without: [ZOD, REACT] },
  { name: "a recipe, from uidl-runtime/recipes", from: "uidl-runtime/recipes", imports: ["compileFormPage"], budget: 18 * KB, without: [ZOD, REACT] },
  { name: "the document schema", imports: ["DocumentSchema"], budget: 104 * KB, without: [REACT, ZOD_COPY] },
  { name: "the semantic validator", imports: ["validateUidlSemantic"], budget: 114 * KB, without: [REACT, ZOD_COPY] },
  { name: "the renderer", imports: ["UIDocumentRenderer"], budget: 212 * KB, without: [ZOD] },
  { name: "the editor", imports: ["Editor"], budget: 396 * KB, without: [ZOD_COPY] },
];

function consumerDir() {
  const dir = mkdtempSync(path.join(tmpdir(), "uidl-bundle-budget-"));
  mkdirSync(path.join(dir, "node_modules"));
  symlinkSync(packageDir, path.join(dir, "node_modules", "uidl-runtime"), "junction");
  return dir;
}

/** An app that uses the case's exports, so that neither bundler can drop them. */
function appSource({ from = "uidl-runtime", imports }) {
  return `import { ${imports.join(", ")} } from "${from}";\nglobalThis.used = [${imports.join(", ")}];\n`;
}

async function withVite(dir, source) {
  const entry = path.join(dir, "app.js");
  writeFileSync(entry, source);
  const result = await viteBuild({
    root: dir,
    configFile: false,
    logLevel: "silent",
    build: {
      write: false,
      reportCompressedSize: false,
      modulePreload: false,
      rolldownOptions: { input: entry, external: isReact, output: { codeSplitting: false } },
    },
  });
  const chunks = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).filter((c) => c.type === "chunk");
  const code = chunks.map((c) => c.code).join("\n");
  const rendered = (chunk) => Object.entries(chunk.modules).filter(([, info]) => info.renderedLength > 0).map(([id]) => id);
  return { code, modules: chunks.flatMap((c) => [...rendered(c), ...c.imports]) };
}

// Vite 7 and before: Rollup resolves through the package's exports with the browser and production
// conditions, replaces process.env.NODE_ENV before it shakes the tree, and esbuild minifies.
const productionEnv = {
  name: "production-env",
  transform: (code) => (code.includes("process.env.NODE_ENV") ? { code: code.replaceAll("process.env.NODE_ENV", '"production"'), map: null } : null),
};

async function withRollup(dir, source) {
  const entry = path.join(dir, "app.js");
  writeFileSync(entry, source);
  const bundle = await rollup({
    input: entry,
    external: isReact,
    logLevel: "silent",
    plugins: [nodeResolve({ browser: true, exportConditions: ["production"] }), productionEnv],
  });
  try {
    const { output } = await bundle.generate({ format: "es", inlineDynamicImports: true });
    const chunks = output.filter((c) => c.type === "chunk");
    const minified = await esbuild.transform(chunks.map((c) => c.code).join("\n"), { loader: "js", format: "esm", minify: true, treeShaking: true });
    const rendered = (chunk) => Object.entries(chunk.modules).filter(([, info]) => info.renderedLength > 0).map(([id]) => id);
    return { code: minified.code, modules: chunks.flatMap((c) => [...rendered(c), ...c.imports]) };
  } finally {
    await bundle.close();
  }
}

async function withEsbuild(dir, source) {
  const result = await esbuild.build({
    stdin: { contents: source, resolveDir: dir, sourcefile: "app.js", loader: "js" },
    absWorkingDir: dir,
    bundle: true,
    minify: true,
    format: "esm",
    platform: "browser",
    write: false,
    metafile: true,
    external: ["react", "react-dom", "react/*", "react-dom/*"],
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  // The metafile lists every file esbuild read; only those with bytes in the output are in it.
  const output = Object.values(result.metafile.outputs)[0];
  const rendered = Object.entries(output.inputs).filter(([, info]) => info.bytesInOutput > 0).map(([file]) => path.resolve(dir, file));
  return { code: result.outputFiles[0].text, modules: [...rendered, ...output.imports.map((i) => i.path)] };
}

const kb = (bytes) => `${(bytes / KB).toFixed(1)} kB`;
let failed = 0;
const dir = consumerDir();
try {
  for (const testCase of CASES) {
    const source = appSource(testCase);
    for (const [bundler, bundle] of [["Vite", withVite], ["Rollup", withRollup], ["esbuild", withEsbuild]]) {
      const { code, modules } = await bundle(dir, source);
      const bytes = Buffer.byteLength(code);
      const problems = [];
      if (bytes > testCase.budget) problems.push(`${kb(bytes)} is over its budget of ${kb(testCase.budget)}`);
      for (const rule of testCase.without ?? []) {
        const found = modules.filter((id) => rule.test(id));
        if (found.length > 0) problems.push(`it contains ${rule.name} (${path.basename(found[0])} and ${found.length - 1} more)`);
      }
      const line = `${testCase.name}, ${bundler}: ${kb(bytes)} (gzip ${kb(gzipSync(code).length)}), budget ${kb(testCase.budget)}`;
      if (problems.length === 0) console.log(`[PASS] ${line}`);
      else {
        failed += 1;
        console.log(`[FAIL] ${line}: ${problems.join("; ")}`);
      }
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failed > 0) {
  console.log(`${failed} bundle${failed === 1 ? "" : "s"} over budget or carrying what the case rules out`);
  process.exit(1);
}
