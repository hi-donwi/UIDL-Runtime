# ADR-0021: An app bundles only the modules it uses

* **Status:** Accepted (2026-12-04)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

The ES build of the package was one file per entry: `uidl-runtime.mjs` and `recipes.mjs`. The first held the whole runtime and the code it bundles from its dependencies: zod, tailwind-merge, clsx, zustand and dnd-kit.

An app's bundler drops what the app does not use by module and by statement. Inside one file, every module's top-level code runs when the file is imported: the component manifests, the zod schemas, the default registry, the theme presets, the dnd-kit sensors. A bundler may not drop such code, and the code keeps alive everything it refers to. `package.json` had no `sideEffects` field either.

So an app paid for the whole runtime whatever it imported. Bundled as an app would bundle them, minified, with React external, Vite and esbuild gave:

| An app that uses | Vite | esbuild |
|---|---|---|
| `createDocumentState` | 277 kB | 290 kB |
| `themeToCssVariables`, `defaultLightTheme` | 276 kB | 289 kB |
| `compileFormPage`, from the root entry | 288 kB | 301 kB |
| `DocumentSchema` | 275 kB | 288 kB |
| `validateUidlSemantic` | 285 kB | 298 kB |
| `UIDocumentRenderer` | 305 kB | 316 kB |
| `Editor` | 370 kB | 367 kB |

The recipe from the root entry also imported React. Only `uidl-runtime/recipes`, built as an entry of its own, was small: 13 kB.

zod is a dependency of the package, so npm installs it for every app. Yet the build carried a copy of its own. An app that uses zod itself bundled two copies, and a fix in zod reached apps only with a release of this package.

## Decision

1. **The ES build is one file per module.** Each module of the runtime is a file at its path under `dist/`, and the two entries keep their names (`uidl-runtime.mjs`, `recipes.mjs`). The code bundled from a dependency is also one file per module, under `dist/vendor/` at its path in that package. A folder named `node_modules` would not be packed.
2. **No module of the package does anything on import.** `package.json` declares `"sideEffects": ["**/*.css"]`. Every top-level statement of the runtime's modules is a declaration, and no module changes what another module reads, unless that module imports it. The theme registry starts empty. The presets do not register themselves. The default component registry is built in the module that exports it. The modules bundled from dependencies only build their own values: tailwind-merge and zustand declare `sideEffects: false`, and dnd-kit and clsx declare nothing.
3. **The CommonJS build stays one file per entry.** Node loads it without a bundler, so tree shaking does not apply to it.

   *Amended 2026-12-05:* one file per entry, not one per module. The modules both entries use are written once, in a file that both entries load: under Vite 6, `uidl-runtime.js` required `recipes.js`; since Vite 8, both require a chunk of their own (`remoteCompiler-<hash>.js`). Either way `uidl-runtime` and `uidl-runtime/recipes` export the same `compilePage`, `createRemotePageCompiler` and error classes.
4. **Each use case has a budget.** `scripts/check-bundle-budget.mjs` bundles small apps against the package, each using a few exports, with Vite and with esbuild. The apps cover the state store, theme tokens, a recipe from either entry, the document schema, the semantic validator, the renderer and the editor.
   - Each bundle must stay within a budget a little above what it bundles today.
   - Some cases must not contain zod: the state store, the theme tokens, the recipes and the renderer.
   - Some must not import React: the recipes, the schema and the validator.
   - The schema, the validator and the editor must not carry a copy of zod from inside the package.
   - The package smoke runs the check against the packed package, and `pnpm run check:bundle-budget` runs it against a build.
5. **zod comes from the app.** The build leaves `zod` to the app's bundler, as it leaves React.
   - The runtime imports zod as a namespace: `import * as z from "zod"`. For the named import `z`, esbuild keeps all of zod. With that import, an app that uses only `DocumentSchema` bundled 448 kB with esbuild instead of 97 kB.
   - A lint rule refuses the named import in the runtime's source.

## Alternatives

| Alternative | Why not |
|---|---|
| Keep one file and mark its top-level calls pure | Every new top-level call would hold on to the runtime again. The top-level code bundled from the dependencies cannot be marked |
| Entries per area (`uidl-runtime/state`, `/schema`, `/editor`) | New public API. Apps would have to change their imports, and an app that imports from the root entry would still pay for everything |
| A few chunks (renderer, editor, schemas) instead of one file per module | An app that uses one helper still pays for the helper's chunk, and the edges of the chunks have to be kept by hand |
| Install tailwind-merge, clsx, zustand and dnd-kit as dependencies instead of bundling them | Changes what npm installs for every app, and the package installs zod alone today. Separate from this decision |
| A single-file ES build for Node beside this one, under the `node` export condition | Two ES builds of the same modules, to save Node about 14 ms once per process (below) |
| Keep zod bundled | An app that uses zod bundles two copies, about 90 kB minified each, and a fix in zod waits for a release of this package |
| Write the schemas with `zod/mini`, about 17 kB | Changes the type of every exported schema |

## Consequences

Measured results, compared with the build before (bundled as above, minified, React external):

| An app that uses | Vite | esbuild |
|---|---|---|
| `createDocumentState` | 2.2 kB | 2.2 kB |
| `themeToCssVariables`, `defaultLightTheme` | 6.9 kB | 8.2 kB |
| `compileFormPage`, from the root entry, without React | 13.3 kB | 15.0 kB |
| `DocumentSchema`, with the app's zod | 95 kB | 97 kB |
| `validateUidlSemantic`, with the app's zod | 104 kB | 106 kB |
| `UIDocumentRenderer`, without zod | 192 kB | 191 kB |
| `Editor`, with the app's zod | 361 kB | 362 kB |

`uidl-runtime/recipes` is unchanged. An app that uses zod 4 itself now bundles one copy of zod, shared with the runtime, instead of two.

Other effects:

- `dist/` holds 99 ES files and their source maps instead of two. `exports`, `main`, `module` and `types` name the same files as before, and `exports` never allowed a deeper import.
- Node, loading an entry without a bundler, now reads one file per module. It also loads all of zod from the app's `node_modules`, unless the app has loaded zod already. Measured on a laptop (Node 22, medians of 12 alternating rounds of fresh processes), once per process:
  - the ES root entry loads in 54 ms instead of 27 ms: about 14 ms for the files, 13 ms for zod;
  - the CommonJS root entry loads in 40 ms instead of 21 ms, all of it zod;
  - `uidl-runtime/recipes`, which does not load zod, loads in 3.7 ms instead of 1.0 ms.
- A module whose import has to do something, such as registering a widget or patching a global, must be added to `sideEffects`. Otherwise an app's bundler drops the import. The budget does not catch that; a test that imports the module for its effect does.
- A change that pulls a large module into a small case fails the budget. A change that has to grow a case raises its budget in the same commit.
- An app gets the zod release its own range resolves within `^4.6.7`, not one this package tested. A fix in zod reaches the app without a release of this package.
