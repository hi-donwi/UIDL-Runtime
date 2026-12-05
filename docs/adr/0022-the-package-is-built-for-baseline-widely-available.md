# ADR-0022: The package is built for the browsers of Baseline Widely Available

* **Status:** Accepted (2026-12-05)
* **Deciders:** Project maintainers
* **Project:** uidl-runtime

## Context

`build.target` in `vite.config.mts` names the browsers down to whose syntax the build writes the package's JavaScript. When the build moved to Vite 8, it kept naming Vite 6's default: `es2020`, Chrome 87, Edge 88, Firefox 78 and Safari 14. A toolchain upgrade was not to change the browsers an app must support. Vite 8's own default is Baseline Widely Available on 2026-01-01: Chrome and Edge 111, Firefox 114, Safari and iOS 16.4.

Those old browsers held for the JavaScript only. The stylesheet, `dist/style.css`, is built by Tailwind CSS 4, and it does not work in them:

- It puts its rules in cascade layers. Its `@layer` blocks (`properties`, `theme`, `base`, `components`, `utilities`) hold 223,754 of its 234,214 bytes, 95.5%. A browser without cascade layers ignores an `@layer` block and every rule in it: Chrome before 99, Firefox before 97, Safari before 15.4. Every browser of the old target is one of them.
- It also uses `@property` (33 rules), `color-mix()` (16 uses) and `oklch()` colours (11 uses).
- Tailwind CSS 4 names Chrome 111, Safari 16.4 and Firefox 128 as the browsers it is built for.

So in Chrome 87 or Safari 14, an app ran the package's JavaScript and showed its components without nearly all of their styles. The package did not support those browsers; its build only said it did.

The old target still cost every app. It lowered syntax that all the browsers the stylesheet works in run:

- class fields, through four helper modules under `dist/_virtual/`;
- logical assignment (`a ??= b`);
- optional chaining, written out as `a == null ? void 0 : a.b` for Chrome 87 and Edge 88.

## Decision

1. **`build.target` names the browsers of Baseline Widely Available on 2026-01-01**, Vite 8's default, written out: `["chrome111", "edge111", "firefox114", "safari16.4", "ios16.4"]`. A later Vite that moves its default does not move the package's browsers with it. Raising them again is a decision of its own, with an ADR.
2. **The package supports Chrome and Edge 111, Firefox 128 and Safari 16.4 (macOS and iOS), or later.** Firefox 114 runs the JavaScript; 128 is the Firefox that Tailwind CSS 4 names for the stylesheet. The README says so under Install.
3. **The TypeScript `lib` stays ES2020.** `tsconfig.json` checks the types, and Vite writes the JavaScript. The code still calls only the built-ins of ES2020. A later built-in is a change of its own, checked against the browsers above.

## Alternatives

| Alternative | Why not |
|---|---|
| Keep Vite 6's target | It names browsers the stylesheet does not work in, and every app pays for the syntax it lowers |
| Leave `build.target` unset, so Vite 8's default | The same browsers today, but a later Vite would move them with no change in this repository |
| `esnext` | Writes the source's syntax as it is: a newer feature in the source would reach apps with no browser named |
| Keep an ES2020 build beside this one | Two builds to test and publish, for browsers the stylesheet does not support |

## Consequences

Measured on `main` at 75a3702, built once with each target:

| | Vite 6's target | Baseline Widely Available |
|---|---|---|
| ES build | 529,895 bytes | 519,186 bytes (-10,709) |
| CommonJS build | 395,469 bytes | 388,930 bytes (-6,539) |
| Source maps | 2,921,727 bytes | 2,900,627 bytes |
| Declarations, `style.css` | 224,617 and 234,214 bytes | unchanged |
| Files under `dist/` | 333 | 329 |

What an app bundles, minified with React external (`scripts/check-bundle-budget.mjs`, against each build), before and after:

| An app that uses | Vite | Rollup | esbuild |
|---|---|---|---|
| `createDocumentState` | 2.7 to 2.0 kB | 2.7 to 2.0 kB | 2.8 to 2.0 kB |
| `themeToCssVariables`, `defaultLightTheme` | 6.9 kB, unchanged | 6.9 kB, unchanged | 8.2 kB, unchanged |
| `compileFormPage` | 14.8 to 14.7 kB | 13.2 to 13.0 kB | 15.0 to 14.8 kB |
| `DocumentSchema`, with the app's zod | 90.8 kB, unchanged | 93.0 kB, unchanged | 96.9 kB, unchanged |
| `validateUidlSemantic`, with the app's zod | 99.4 kB, unchanged | 101.6 kB, unchanged | 105.6 to 105.5 kB |
| `UIDocumentRenderer` | 189.1 to 186.9 kB | 190.0 to 187.1 kB | 191.2 to 188.3 kB |
| `Editor`, with the app's zod | 351.2 to 348.9 kB | 354.9 to 351.5 kB | 361.3 to 357.9 kB |

Every case stays within its budget, which this change leaves as it was.

- The four helper modules under `dist/_virtual/_@oxc-project_runtime@0.160.0/helpers/esm/` that lowered class fields are gone, and so is their import from each file that had one.
- 20 of the 105 JavaScript files no longer parse as ES2020. They use class fields (126 times in 17 files) and logical assignment (34 times in 7 files).
- An app that supports a browser older than these must transpile the package itself. Its bundler may not do so by default: many leave the code under `node_modules` as it is.
- The declarations and the stylesheet do not change, nor does what the package exports.
