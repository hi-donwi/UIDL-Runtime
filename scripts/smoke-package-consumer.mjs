import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const packageJson = JSON.parse(readFileSync(path.join(projectRoot, "package.json"), "utf8"));
const tempRoot = path.join(tmpdir(), `uidl-runtime-consumer-${Date.now()}`);
const nodeModules = path.join(tempRoot, "node_modules");
const unpackedPackage = path.join(tempRoot, "package");

// One real document for every consumer below: registry widgets, a state binding and an action.
const smokeDocument = {
  version: "1.0",
  id: "package-consumer-smoke",
  name: "Package consumer smoke",
  state: { status: "Idle" },
  root: {
    id: "root",
    type: "Column",
    children: [
      { id: "status", type: "Text", props: { value: { $bind: "state.status" } } },
      {
        id: "save",
        type: "Button",
        testId: "save",
        props: { label: "Save" },
        events: { onClick: [{ setState: { path: "status", value: "Saved" } }] },
      },
    ],
  },
};

// A node's props are data. Under React 18 an `is` prop makes React write every other prop as a
// raw attribute, so this document would arrive with an inline event handler if the renderer
// passed its props on untouched. Only this script renders under React 18.
const hostilePropsDocument = {
  version: "1.0",
  id: "package-consumer-hostile-props",
  name: "Package consumer hostile props",
  root: {
    id: "probe",
    type: "Container",
    testId: "probe",
    props: { is: "x-probe", onmouseover: "globalThis.inlineHandlerRan = true" },
  },
};

function run(command, args, options = {}) {
  execFileSync(command, args, {
    cwd: options.cwd ?? projectRoot,
    stdio: "inherit",
    env: { ...process.env, CI: "1", ...options.env },
  });
}

function linkDependency(name, intoNodeModules = nodeModules) {
  const source = path.join(projectRoot, "node_modules", name);
  const target = path.join(intoNodeModules, name);
  mkdirSync(path.dirname(target), { recursive: true });
  symlinkSync(source, target, "junction");
}

/**
 * Both ends of every clause in the React peer range: `^18.0.0 || ^19.0.0` gives 18.0.0, ^18.0.0,
 * 19.0.0 and ^19.0.0, the oldest release each clause admits and the newest npm resolves.
 */
function reactPeerSpecs() {
  const { react, "react-dom": reactDom } = packageJson.peerDependencies;
  if (react !== reactDom) {
    throw new Error(`react (${react}) and react-dom (${reactDom}) must share one peer range`);
  }
  return react.split("||").flatMap((part) => {
    const clause = part.trim();
    const oldest = /^\^(\d+\.\d+\.\d+)$/.exec(clause)?.[1];
    if (!oldest) throw new Error(`cannot derive the React versions to test from the peer clause "${clause}"`);
    return [oldest, clause];
  });
}

// Mounts the smoke document in a DOM, clicks its button and waits for the re-render. It polls
// instead of using `act`, which React does not ship in production builds, and both builds run.
const mountCheck = (format, loadRuntime) => `${loadRuntime}
const uidl = ${JSON.stringify(smokeDocument)};
const hostileProps = ${JSON.stringify(hostilePropsDocument)};
const reported = [];
let label = "React (not loaded), ${format}";

function fail(error) {
  console.log("[FAIL] " + label + ": " + (error && error.message ? error.message : String(error)));
  for (const line of reported) console.log("  reported: " + line.split("\\n")[0]);
  process.exit(1);
}
process.on("uncaughtException", fail);

async function settle(ready, failure) {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(failure);
}

(async () => {
  const jsdom = await import("jsdom");
  const { window } = new (jsdom.JSDOM ?? jsdom.default.JSDOM)(
    '<!doctype html><html><body><div id="root"></div></body></html>',
    { pretendToBeVisual: true },
  );
  for (const [name, value] of [["window", window], ["document", window.document], ["navigator", window.navigator]]) {
    Object.defineProperty(globalThis, name, { value, configurable: true });
  }
  console.error = (...args) => reported.push(args.map(String).join(" "));

  const React = require("react");
  const { createRoot } = require("react-dom/client");
  label = "React " + React.version + ", " + process.env.NODE_ENV + ", ${format}";
  const { UIDocumentRenderer, createDocumentState } = await loadRuntime();

  const stateStore = createDocumentState(uidl.state).getState();
  const root = createRoot(window.document.getElementById("root"));
  root.render(React.createElement(UIDocumentRenderer, { document: uidl, stateStore }));
  const text = () => window.document.body.textContent ?? "";
  await settle(() => text().includes("Idle"), "the document did not mount");
  // Clicked at once, before React has run the mount effects: the write must still be rendered.
  window.document.querySelector('[data-testid="save"]').click();
  await settle(() => text().includes("Saved"), "the click did not run its action and re-render");
  root.unmount();

  // The runtime says in development which props it held back; that is not what this checks.
  console.warn = () => {};
  const probeRoot = createRoot(window.document.getElementById("root"));
  probeRoot.render(React.createElement(UIDocumentRenderer, { document: hostileProps }));
  const probe = () => window.document.querySelector('[data-testid="probe"]');
  await settle(() => probe() !== null, "the document with hostile props did not mount");
  for (const attribute of ["onmouseover", "is"]) {
    if (probe().hasAttribute(attribute)) throw new Error("a document prop reached the DOM as the attribute " + attribute);
  }
  probeRoot.unmount();
  if (reported.length > 0) throw new Error("the render logged errors");
  console.log("[PASS] " + label);
})().catch(fail);
`;

try {
  mkdirSync(nodeModules, { recursive: true });
  mkdirSync(path.join(tempRoot, "src"), { recursive: true });

  const packOutput = execFileSync("npm", ["pack", "--json"], { cwd: projectRoot, encoding: "utf8" });
  const [{ filename }] = JSON.parse(packOutput);
  const tarball = path.join(projectRoot, filename);

  mkdirSync(unpackedPackage, { recursive: true });
  run("tar", ["-xzf", tarball, "-C", unpackedPackage, "--strip-components=1"], { cwd: tempRoot });
  symlinkSync(unpackedPackage, path.join(nodeModules, packageJson.name), "junction");

  // React has to come from the consumer. A copy of `react/jsx-runtime` inside the bundle reads
  // internals that only its own major has, so the package then renders under that major alone.
  // The ES build is one file per module, so every script file is read.
  const scripts = readdirSync(path.join(unpackedPackage, "dist"), { recursive: true }).filter((file) => /\.[cm]?js$/.test(file));
  for (const file of scripts) {
    const bundle = readFileSync(path.join(unpackedPackage, "dist", file), "utf8");
    if (/__(CLIENT|SERVER|SECRET)_INTERNALS_DO_NOT_USE/.test(bundle)) {
      throw new Error(`dist/${file} bundles React internals; keep react, react-dom and their subpaths external`);
    }
    // The modules are written as ES modules, which are strict, so their CommonJS build has to be
    // strict too. A `.js` file of this package is CommonJS: the ES build is `.mjs`.
    if (file.endsWith(".js") && !/^(["'])use strict\1/.test(bundle)) {
      throw new Error(`dist/${file} is CommonJS without "use strict" at its top, so it runs in sloppy mode`);
    }
  }

  for (const name of new Set([...Object.keys(packageJson.dependencies ?? {}), ...Object.keys(packageJson.peerDependencies ?? {})])) {
    linkDependency(name);
  }

  // An app pays only for what it imports: bundled against the packed package, each case in the
  // budget script stays within its bytes and carries none of the modules it rules out.
  run(process.execPath, [path.join(projectRoot, "scripts", "check-bundle-budget.mjs"), unpackedPackage]);

  writeFileSync(
    path.join(tempRoot, "package.json"),
    `${JSON.stringify({ type: "module", private: true, dependencies: { "uidl-runtime": "file:./package" }, devDependencies: { "@vitejs/plugin-react": packageJson.devDependencies["@vitejs/plugin-react"], vite: packageJson.devDependencies.vite, typescript: packageJson.devDependencies.typescript } }, null, 2)}\n`,
  );
  writeFileSync(path.join(tempRoot, "index.html"), `<div id="root"></div><script type="module" src="/src/main.tsx"></script>\n`);
  writeFileSync(
    path.join(tempRoot, "src", "main.tsx"),
    `import React from "react";\nimport { createRoot } from "react-dom/client";\nimport { Editor, renderUIDocument, type UIDLDocument } from "uidl-runtime";\nimport "uidl-runtime/style.css";\n\nconst uidl: UIDLDocument = ${JSON.stringify(smokeDocument)};\n\nif (typeof Editor !== "function") {\n  throw new Error("Editor export is not callable");\n}\n\nconst element = renderUIDocument(uidl);\ncreateRoot(document.getElementById("root")!).render(React.createElement(React.Fragment, null, element));\n`,
  );

  run(path.join(projectRoot, "node_modules", ".bin", "vite"), ["build"], { cwd: tempRoot });

  // The renderer has to work on every React release the peer range names. Bundling a consumer,
  // as above, cannot show that: a package that only renders under one React major still builds.
  // So each end of the range gets the packed package installed beside it and mounts a document,
  // through both entry formats and in both React builds.
  for (const spec of reactPeerSpecs()) {
    const hostRoot = mkdtempSync(path.join(tmpdir(), "uidl-react-host-"));
    try {
      writeFileSync(path.join(hostRoot, "package.json"), `${JSON.stringify({ private: true })}\n`);
      run(
        "npm",
        ["install", "--no-audit", "--no-fund", "--ignore-scripts", "--prefer-offline", tarball, `react@${spec}`, `react-dom@${spec}`],
        { cwd: hostRoot },
      );
      linkDependency("jsdom", path.join(hostRoot, "node_modules"));
      writeFileSync(
        path.join(hostRoot, "mount.mjs"),
        mountCheck(
          "ESM",
          `import { createRequire } from "node:module";\nconst require = createRequire(import.meta.url);\nconst loadRuntime = () => import("uidl-runtime");`,
        ),
      );
      writeFileSync(path.join(hostRoot, "mount.cjs"), mountCheck("CommonJS", `const loadRuntime = async () => require("uidl-runtime");`));
      for (const script of ["mount.mjs", "mount.cjs"]) {
        for (const mode of ["development", "production"]) {
          run(process.execPath, [script], { cwd: hostRoot, env: { NODE_ENV: mode } });
        }
      }
    } finally {
      rmSync(hostRoot, { recursive: true, force: true });
    }
  }

  // `uidl-runtime/recipes` must load with nothing else installed: no React, no zod. The package
  // is copied, not linked, into a folder with no other node_modules anywhere above it, so a
  // recipe bundle that imported React would fail to resolve here.
  const bareRoot = mkdtempSync(path.join(tmpdir(), "uidl-recipes-bare-"));
  try {
    cpSync(unpackedPackage, path.join(bareRoot, "node_modules", packageJson.name), { recursive: true });
    writeFileSync(path.join(bareRoot, "package.json"), `${JSON.stringify({ type: "module", private: true })}\n`);
    const meta = {
      name: "invoices",
      label: { id: "Faktur", en: "Invoices" },
      titleField: "number",
      fields: [{ key: "number", label: { id: "Nomor", en: "Number" }, widget: "TextField" }],
      columns: [{ field: "number" }],
      defaultSort: { field: "number", dir: "asc" },
    };
    const caps = { collections: ["invoices"], commands: [] };
    const check = (load) =>
      `${load}\nconst doc = compilePage({ recipe: "list", meta: ${JSON.stringify(meta)}, hostCapabilities: ${JSON.stringify(caps)} });\n` +
      `if (!doc.root || PAGE_RECIPES.length < 7) throw new Error("recipes did not compile a list page");\n`;
    writeFileSync(path.join(bareRoot, "esm.mjs"), check(`import { compilePage, PAGE_RECIPES } from "uidl-runtime/recipes";`));
    writeFileSync(path.join(bareRoot, "cjs.cjs"), check(`const { compilePage, PAGE_RECIPES } = require("uidl-runtime/recipes");`));
    run(process.execPath, ["esm.mjs"], { cwd: bareRoot });
    run(process.execPath, ["cjs.cjs"], { cwd: bareRoot });

    // The gallery ships as data, so a gallery UI can read it without a copy of its own.
    writeFileSync(
      path.join(bareRoot, "catalog.cjs"),
      `const gallery = require("uidl-runtime/catalog/gallery.json");\n` +
        `if (!Array.isArray(gallery.entries) || gallery.entries.length === 0) throw new Error("empty gallery");\n` +
        `for (const e of gallery.entries) if (!e.documents || !e.documents.en) throw new Error(e.id + " has no English document");\n`,
    );
    run(process.execPath, ["catalog.cjs"], { cwd: bareRoot });
  } finally {
    rmSync(bareRoot, { recursive: true, force: true });
  }

  // What npm installs for a project that depends on this package and nothing else. React is the
  // renderer's optional peer, so a project that only compiles pages must not receive it; npm
  // installs a dependency's required peers on its own, which is how 0.1.7 still installed React
  // (it listed react, and @dnd-kit that requires React, as dependencies).
  const installRoot = mkdtempSync(path.join(tmpdir(), "uidl-install-"));
  try {
    writeFileSync(path.join(installRoot, "package.json"), `${JSON.stringify({ private: true })}\n`);
    run("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", "--prefer-offline", tarball], { cwd: installRoot });
    const installed = ["react", "react-dom"].filter((name) => existsSync(path.join(installRoot, "node_modules", name)));
    if (installed.length > 0) {
      throw new Error(`npm installed ${installed.join(" and ")} with ${packageJson.name} alone; only the renderer needs React`);
    }
  } finally {
    rmSync(installRoot, { recursive: true, force: true });
  }
} finally {
  for (const entry of [`${packageJson.name}-${packageJson.version}.tgz`]) {
    rmSync(path.join(projectRoot, entry), { force: true });
  }
  rmSync(tempRoot, { recursive: true, force: true });
}
