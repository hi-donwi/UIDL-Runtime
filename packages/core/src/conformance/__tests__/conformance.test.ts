import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, it, expect } from "vitest";
import { evaluate } from "../../expr/evaluate";
import { resolvePath } from "../../state/bindings";
import { DocumentSchema } from "../../schemas/document";
import { ActionSchema } from "../../schemas/actions";
import { assertSupportedDocumentVersion, DocumentVersionError } from "../../version";
import { ActionInterpreter } from "../../actions/interpreter";
import { createDocumentState } from "../../state/createDocumentState";
import { renderUIDocument, createRenderContext } from "../../renderer/renderDocument";
import { UIDocumentRenderer } from "../../renderer/UIDocumentRenderer";
import { createRegistry, defaultRegistry } from "../../registry/registry";
import { createThemeEngine, tokenRefToCssVar } from "../../theme/engine";
import { defaultDarkTheme, defaultLightTheme } from "../../theme/presets";
import { meridianDarkTheme, meridianLightTheme } from "../../theme/meridianPreset";
import type { UIDLDocument } from "../../types";
import type { Action } from "../../types/actions";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../../../..");

function* walk(dir: string): Iterable<string> {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      yield* walk(full);
    } else if (entry.endsWith(".json")) {
      yield full;
    }
  }
}

interface ConformanceCase {
  id: string;
  class: "expression" | "binding" | "condition" | "render" | "event" | "data" | "error" | "action" | "action-exec" | "theme";
  status: "active" | "planned";
  spec: string;
  input: unknown;
  context: Record<string, unknown>;
  expected: unknown;
}

/** A node as a `render` case expects it: these props, and exactly these nodes inside it. */
interface ExpectedNode {
  id: string;
  type: string;
  props?: Record<string, unknown>;
  children?: ExpectedNode[];
}

/** Holds each type of the default registry, as a widget that shows what it was given. */
const probes = createRegistry();
const probed = new Map<string, Record<string, unknown>>();
for (const { type, category, acceptsChildren } of defaultRegistry.list()) {
  probes.register({
    type,
    category,
    acceptsChildren,
    component: function Probe({ children, ...props }: Record<string, unknown>) {
      const key = String(probed.size);
      probed.set(key, props);
      return React.createElement("node", { type, "data-node-id": props["data-node-id"], "data-probe": key }, children as React.ReactNode);
    },
  });
}

/** The nodes `element` holds, with the props of `expected` that they were given. */
function shownIn(element: Element, expected: ExpectedNode[] = []): ExpectedNode[] {
  return [...element.children].flatMap((child, index) => {
    if (child.tagName !== "NODE") return shownIn(child, expected);
    const given = probed.get(child.getAttribute("data-probe")!)!;
    const wanted = expected[index];
    const node: ExpectedNode = { id: child.getAttribute("data-node-id")!, type: child.getAttribute("type")! };
    if (wanted?.props) node.props = Object.fromEntries(Object.keys(wanted.props).map((name) => [name, given[name] ?? null]));
    const children = shownIn(child, wanted?.children);
    return [children.length > 0 || wanted?.children ? { ...node, children } : node];
  });
}

const casesDir = join(REPO_ROOT, "conformance", "cases");
const allCases = [...walk(casesDir)].map((file) => JSON.parse(readFileSync(file, "utf8")) as ConformanceCase);
const active = allCases.filter((c) => c.status === "active");

describe("conformance (spec v1)", () => {
  describe("expression", () => {
    for (const c of active.filter((c) => c.class === "expression")) {
      it(`evaluates ${c.id}`, () => {
        // undefined cannot round-trip through JSON; cases encode it as null.
        expect(evaluate(c.input, c.context) ?? null).toEqual(c.expected);
      });
    }
  });

  describe("condition", () => {
    for (const c of active.filter((c) => c.class === "condition")) {
      it(`condition ${c.id}`, () => {
        expect(Boolean(evaluate(c.input, c.context))).toBe(c.expected);
      });
    }
  });

  describe("binding", () => {
    for (const c of active.filter((c) => c.class === "binding")) {
      it(`resolves ${c.id}`, () => {
        const input = c.input as { $bind: string };
        const result = resolvePath(input.$bind, c.context);
        // undefined cannot round-trip through JSON; cases encode it as null.
        expect(result ?? null).toEqual(c.expected);
      });
    }
  });

  describe("action", () => {
    for (const c of active.filter((c) => c.class === "action")) {
      it(`accepts ${c.id}`, () => {
        const parsed = ActionSchema.safeParse(c.input);
        expect(parsed.success, `expected action ${c.id} to match the v1 action vocabulary`).toBe(c.expected);
      });
    }
  });

  describe("action-exec", () => {
    for (const c of active.filter((c) => c.class === "action-exec")) {
      it(`executes ${c.id}`, () => {
        const initial = { ...((c.context.state as Record<string, unknown> | undefined) ?? {}) };
        const store = createDocumentState(initial);
        const report = new ActionInterpreter({ stateStore: store.getState() }).run(c.input as Action);
        const expected = c.expected as { ok: boolean; code?: string; state: Record<string, unknown> };
        expect(report.ok).toBe(expected.ok);
        if (!expected.ok) {
          expect(report.error?.code).toBe(expected.code);
        }
        expect(store.getState().state).toEqual(expected.state);
      });
    }
  });

  describe("theme", () => {
    const themes = {
      "default-light": defaultLightTheme,
      "default-dark": defaultDarkTheme,
      "meridian-light": meridianLightTheme,
      "meridian-dark": meridianDarkTheme,
    } as const;
    for (const c of active.filter((x) => x.class === "theme")) {
      it(`resolves ${c.id}`, () => {
        const input = c.input as { theme: string; ref: string };
        const theme = themes[input.theme as keyof typeof themes];
        expect(theme, `case ${c.id} names a shipped theme`).toBeDefined();
        const engine = createThemeEngine(theme);
        if (input.ref.startsWith("{")) {
          expect(tokenRefToCssVar(input.ref) ?? null).toEqual(c.expected);
        } else {
          expect(engine.resolveToken(input.ref) ?? null).toEqual(c.expected);
        }
      });
    }
  });

  describe("render", () => {
    afterEach(cleanup);
    for (const c of active.filter((c) => c.class === "render")) {
      it(`renders ${c.id}`, () => {
        const doc = c.input as UIDLDocument;
        const rendered = renderUIDocument(doc, { registry: probes });
        if (!Array.isArray(c.expected)) {
          expect(React.isValidElement(rendered), `expected ${c.id} to render a valid element`).toBe(c.expected);
          return;
        }
        expect(shownIn(render(rendered).container, c.expected)).toEqual(c.expected);
        cleanup();
        const live = React.createElement(UIDocumentRenderer, { document: doc, registry: probes });
        expect(shownIn(render(live).container, c.expected)).toEqual(c.expected);
      });
    }
  });

  describe("event", () => {
    afterEach(cleanup);
    for (const c of active.filter((c) => c.class === "event")) {
      it(`runs ${c.id}`, () => {
        const document = c.input as UIDLDocument;
        const stateStore = createDocumentState(document.state).getState();
        render(React.createElement(UIDocumentRenderer, { document, registry: probes, stateStore }));
        for (const { node, event } of (c.context as { fire: { node: string; event: string }[] }).fire) {
          const shown = [...probed.values()].reverse().find((props) => props["data-node-id"] === node);
          expect(shown, `expected ${node} to be shown`).toBeDefined();
          act(() => (shown![event] as (() => void) | undefined)?.());
        }
        expect({ state: stateStore.getValue() }).toEqual(c.expected);
      });
    }
  });

  describe("data", () => {
    for (const c of active.filter((c) => c.class === "data")) {
      it(`resolves dataSource ${c.id}`, () => {
        const input = c.input as { key: string; config: unknown };
        const doc = {
          version: "1.0.0",
          id: c.id,
          name: c.id,
          root: { id: "root", type: "Container" },
          dataSources: { [input.key]: input.config },
        } as UIDLDocument;
        const context = createRenderContext(doc);
        expect(context.data[input.key]).toEqual(c.expected);
      });
    }
  });

  describe("error", () => {
    for (const c of active.filter((c) => c.class === "error")) {
      it(`reports ${c.expected} for ${c.id}`, () => {
        if (c.expected === "DOCUMENT_VALIDATION") {
          const parsed = DocumentSchema.safeParse(c.input);
          expect(parsed.success, `expected document ${c.id} to fail validation`).toBe(false);
          return;
        }
        if (c.expected === "UNSUPPORTED_VERSION" || c.expected === "MALFORMED_VERSION") {
          const version = (c.input as { version?: unknown }).version;
          let caught: unknown;
          try {
            assertSupportedDocumentVersion(version);
          } catch (error) {
            caught = error;
          }
          expect(caught, `expected ${c.id} to raise a version error`).toBeInstanceOf(DocumentVersionError);
          expect((caught as DocumentVersionError).code).toBe(c.expected);
          return;
        }
        if (c.expected === "UNKNOWN_ACTION") {
          const report = new ActionInterpreter().run(c.input as Action);
          expect(report.ok, `expected ${c.id} to be rejected`).toBe(false);
          expect(report.error?.code).toBe("UNKNOWN_ACTION");
          return;
        }
        throw new Error(`conformance harness has no runner for error code ${String(c.expected)}`);
      });
    }
  });

  it(`reports the active case corpus (${active.length} active, ${allCases.length - active.length} planned)`, () => {
    expect(active.length).toBeGreaterThan(0);
  });
});