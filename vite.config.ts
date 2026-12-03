import { defineConfig, type Rollup } from "vite";
import react from "@vitejs/plugin-react";
import dts from "vite-plugin-dts";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

const sourceRoot = path.resolve(__dirname, "packages/core/src");

/**
 * Where a module lands in the ES build: at its path under the source root, or, for a bundled
 * dependency, under `vendor/` at its path in that package. A folder named `node_modules` would
 * not be packed.
 */
function esModuleFileName(chunk: Rollup.PreRenderedChunk): string {
  const id = (chunk.facadeModuleId ?? "").replaceAll("\\", "/");
  const inDependency = id.lastIndexOf("/node_modules/");
  if (inDependency === -1) return `${chunk.name}.mjs`;
  return `vendor/${id.slice(inDependency + "/node_modules/".length).replace(/\.[cm]?[jt]sx?$/, "")}.mjs`;
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    dts({
      include: ["packages/core/src/**/*.ts", "packages/core/src/**/*.tsx"],
      exclude: ["packages/core/src/**/*.test.ts", "packages/core/src/**/*.test.tsx", "packages/core/src/test/**"],
      entryRoot: "packages/core/src",
      outDir: "dist",
    }),
  ],
  resolve: {
    alias: {
      "~": path.resolve(__dirname, "./packages/core/src"),
      "@uidl-runtime/core": path.resolve(__dirname, "./packages/core/src"),
      "@uidl-runtime/templates": path.resolve(__dirname, "./packages/templates/src"),
      "uidl-runtime": path.resolve(__dirname, "./packages/core/src"),
    },
  },
  build: {
    lib: {
      // Two entries: the full runtime, and the page recipes alone. Recipes are pure functions
      // from metadata to a UIDL document, so a compiler, a server, or a CLI can build pages
      // without React in its dependency graph (`uidl-runtime/recipes`).
      entry: {
        "uidl-runtime": path.resolve(__dirname, "packages/core/src/index.ts"),
        recipes: path.resolve(__dirname, "packages/core/src/compiler/index.ts"),
      },
      name: "VisualBuild",
      fileName: (format, entryName) => `${entryName}.${format === "es" ? "mjs" : "js"}`,
    },
    rollupOptions: {
      // React is the consumer's. The patterns cover subpaths too: the automatic JSX transform
      // imports `react/jsx-runtime`, which the bare names do not match, so the bundle used to
      // carry its own copy of that module and rendered only under the React major it was built on.
      // zod is a dependency: the app's bundler resolves it, so that an app that uses zod itself
      // keeps one copy (ADR-0021).
      external: [/^react(\/.*)?$/, /^react-dom(\/.*)?$/, /^zod(\/.*)?$/],
      output: [
        // One file per module, so that an app's bundler keeps only the modules the app uses
        // (package.json declares that none of them has side effects). In one file, every
        // module's top-level code ran on import and kept the whole runtime (ADR-0021).
        {
          format: "es",
          preserveModules: true,
          preserveModulesRoot: sourceRoot,
          entryFileNames: esModuleFileName,
        },
        { format: "cjs" },
      ],
    },
    sourcemap: true,
  },
});
