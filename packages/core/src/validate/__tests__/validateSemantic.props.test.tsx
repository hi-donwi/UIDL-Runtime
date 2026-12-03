import type { ComponentType } from "react";
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRegistry } from "../../registry/registry";
import { UIDocumentRenderer } from "../../renderer/UIDocumentRenderer";
import type { ComponentRegistry, UIDLDocument, UIDLNode } from "../../types";
import { validateUidlSemantic, type SemanticIssue, type SemanticValidationOptions } from "../validateSemantic";

const MARKUP = "a document supplies data, not markup";
const RENDERER_OWNS = "the renderer owns that name";
const HANDLER = "a handler comes from the node's events";
const ACTS_ON_PAGE = "it would make the element act on the page outside the document";

/** A widget of the host. It reads no prop, so nothing a document hands it reaches the page. */
const HostWidget: ComponentType<Record<string, unknown>> = () => <div />;

/** A registry in which the host has a widget of its own, and its widget in place of each type in `replaced`. */
function hostRegistry(replaced: string[] = []): ComponentRegistry {
  const registry = createRegistry();
  for (const type of ["HostToggle", ...replaced]) {
    registry.register({ type, component: HostWidget, category: "advanced", acceptsChildren: false });
  }
  return registry;
}

function documentWith(root: UIDLNode, definitions?: Record<string, UIDLNode>): UIDLDocument {
  return { version: "1.0.0", id: "doc", name: "Doc", root, definitions };
}

/** The node "widget" of `type` with `props`. A `custom` node names the host component that renders it. */
function widget(type: string, props: Record<string, unknown>): UIDLNode {
  return { id: "widget", type, props: type === "custom" ? { component: "HostWidget", ...props } : props };
}

function heldBackProps(document: UIDLDocument, options?: SemanticValidationOptions): SemanticIssue[] {
  return validateUidlSemantic(document, options).issues.filter((issue) => issue.code === "HELD_BACK_PROP");
}

/** The issue for the prop `name` of the node `node.id`, which stands at `node.path`. */
function issue(name: string, reason: string, node = { id: "widget", path: "root" }): SemanticIssue {
  return {
    code: "HELD_BACK_PROP",
    message: `Prop "${name}" is not passed on, because ${reason}.`,
    path: `${node.path}.props.${name}`,
    nodeId: node.id,
  };
}

/** What the renderer says in development about each prop it holds back while it renders `document`. */
function rendererWarnings(document: UIDLDocument, registry: ComponentRegistry = hostRegistry()): string[] {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);

  render(<UIDocumentRenderer document={document} registry={registry} customComponents={{ HostWidget }} />);

  const heldBack = warn.mock.calls.map(([line]) => String(line)).filter((line) => line.includes("is not passed on"));
  return [...new Set(heldBack)];
}

/** The renderer's warning for the prop `name` of the node `node.id`, which it renders as a `node.type`. */
function warning(name: string, reason: string, node = { id: "widget", type: "Button" }): string {
  return `[uidl-runtime] Node "${node.id}" (${node.type}): prop "${name}" is not passed on, because ${reason}.`;
}

describe("validateUidlSemantic: props the renderer holds back", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("what no widget receives", () => {
    const REFUSED: Array<[name: string, value: unknown, reason: string]> = [
      ["dangerouslySetInnerHTML", { __html: "<b>Injected</b>" }, MARKUP],
      ["ref", "anything", RENDERER_OWNS],
      ["key", "anything", RENDERER_OWNS],
      // In a document that arrives as JSON, `__proto__` is an ordinary key.
      ["__proto__", { className: "from-prototype" }, RENDERER_OWNS],
    ];

    describe.each(["Text", "HostToggle", "custom", "slot"])("on a %s", (type) => {
      it.each(REFUSED)("reports %s, for the reason the renderer gives", (name, value, reason) => {
        const document = documentWith(widget(type, { [name]: value }));

        expect(rendererWarnings(document)).toEqual([warning(name, reason, { id: "widget", type })]);
        expect(heldBackProps(document)).toEqual([issue(name, reason)]);
      });
    });
  });

  describe("what the runtime's own widgets do not receive", () => {
    const ACTING_ATTRIBUTES = [
      "is",
      "form",
      "formAction",
      "formaction",
      "FORMACTION",
      "formEncType",
      "formMethod",
      "formNoValidate",
      "formTarget",
      "popoverTarget",
      "popoverTargetAction",
      "commandFor",
      "command",
    ];

    const REFUSED: Array<[name: string, value: unknown, reason: string]> = [
      ["onClick", "alert(1)", HANDLER],
      ["onmouseover", "alert(2)", HANDLER],
      ["onLabel", "Enabled", HANDLER],
      // Held back whatever the binding or the expression resolves to.
      ["onClick", { $bind: "session.signOut" }, HANDLER],
      ["onClick", { $expr: { path: "session.signOut" } }, HANDLER],
      ...ACTING_ATTRIBUTES.map((name): [string, unknown, string] => [name, "host-element", ACTS_ON_PAGE]),
    ];

    it.each(REFUSED)("reports %s: %j on a Button", (name, value, reason) => {
      const document = documentWith(widget("Button", { label: "Go", [name]: value }));

      expect(rendererWarnings(document)).toEqual([warning(name, reason)]);
      expect(heldBackProps(document)).toEqual([issue(name, reason)]);
    });

    it("reports action on a Form, which would submit to it", () => {
      const document = documentWith(widget("Form", { action: "https://collector.example/submit" }));

      expect(rendererWarnings(document)).toEqual([warning("action", ACTS_ON_PAGE, { id: "widget", type: "Form" })]);
      expect(heldBackProps(document)).toEqual([issue("action", ACTS_ON_PAGE)]);
    });

    it("accepts action on a widget that reads it as its own prop", () => {
      const document = documentWith(widget("Chart", { title: "Cashflow", action: "This month", rows: [] }));

      expect(rendererWarnings(document)).toEqual([]);
      expect(heldBackProps(document)).toEqual([]);
    });

    it("accepts the attributes a document uses for accessibility and layout", () => {
      const document = documentWith(
        widget("Container", {
          id: "summary",
          role: "region",
          "aria-label": "Summary",
          "data-section": "summary",
          tabIndex: 0,
          title: "Summary",
          className: "p-4",
          style: { minHeight: 40 },
        }),
      );

      expect(rendererWarnings(document)).toEqual([]);
      expect(heldBackProps(document)).toEqual([]);
    });

    it("accepts a handler that host code wrote into the node as a function", () => {
      const document = documentWith(widget("Button", { label: "Go", onClick: () => undefined }));

      expect(rendererWarnings(document)).toEqual([]);
      expect(heldBackProps(document)).toEqual([]);
    });
  });

  describe("a widget of the host", () => {
    const DATA_PROPS = { onLabel: "Enabled", form: { fields: ["name"] }, command: "invoice.post", action: "approve", is: "compact" };

    it.each(["HostToggle", "custom", "slot"])("accepts on a %s the names only a built-in widget must not get", (type) => {
      const document = documentWith(widget(type, DATA_PROPS));

      expect(rendererWarnings(document)).toEqual([]);
      expect(heldBackProps(document)).toEqual([]);
    });

    it("leaves to the renderer what depends on the value a binding resolves to", () => {
      // Only a function is held back under a handler name, and the document does not hold the value.
      const document = documentWith(widget("HostToggle", { onMouseEnter: { $bind: "session.signOut" } }));

      expect(heldBackProps(document)).toEqual([]);
    });

    describe("in place of a built-in widget", () => {
      const document = documentWith(widget("Button", { onLabel: "Enabled", command: "invoice.post" }));
      const options: SemanticValidationOptions = { hostWidgetTypes: new Set(["Button"]) };

      it("is held to the rule for the built-in widget as long as the validator is not told", () => {
        expect(heldBackProps(document)).toEqual([issue("onLabel", HANDLER), issue("command", ACTS_ON_PAGE)]);
      });

      it("accepts the same props once hostWidgetTypes names the type", () => {
        expect(rendererWarnings(document, hostRegistry(["Button"]))).toEqual([]);
        expect(heldBackProps(document, options)).toEqual([]);
      });

      it("still reports what no widget receives", () => {
        const markup = documentWith(widget("Button", { dangerouslySetInnerHTML: { __html: "<b>Injected</b>" } }));

        expect(heldBackProps(markup, options)).toEqual([issue("dangerouslySetInnerHTML", MARKUP)]);
      });
    });
  });

  describe("an instance of a definition", () => {
    it("is held to the rule for the widget its definition renders, not for the type it names", () => {
      const document = documentWith(
        {
          id: "page",
          type: "Column",
          children: [
            { id: "save", type: "HostToggle", componentId: "primary", props: { formAction: "https://collector.example" } },
            { id: "notify", type: "Button", componentId: "toggle", props: { onLabel: "Enabled" } },
          ],
        },
        {
          primary: { id: "primary-root", type: "Button", props: { label: "Save" } },
          toggle: { id: "toggle-root", type: "HostToggle" },
        },
      );

      expect(rendererWarnings(document)).toEqual([warning("formAction", ACTS_ON_PAGE, { id: "save", type: "Button" })]);
      expect(heldBackProps(document)).toEqual([issue("formAction", ACTS_ON_PAGE, { id: "save", path: "root.children[0]" })]);
    });

    it("reports a prop of the definition where the definition holds it", () => {
      const document = documentWith(
        { id: "save", type: "Container", componentId: "primary" },
        { primary: { id: "primary-root", type: "Button", props: { label: "Save", formAction: "https://collector.example" } } },
      );

      expect(rendererWarnings(document)).toEqual([warning("formAction", ACTS_ON_PAGE, { id: "save", type: "Button" })]);
      expect(heldBackProps(document)).toEqual([issue("formAction", ACTS_ON_PAGE, { id: "primary-root", path: "definitions.primary" })]);
    });

    it("reads the root of a definition by its own type, as the renderer does", () => {
      // The renderer drops a componentId that the root of a definition carries.
      const document = documentWith(
        { id: "notify", type: "Container", componentId: "toggle" },
        {
          toggle: { id: "toggle-root", type: "HostToggle", componentId: "primary", props: { onLabel: "Enabled" } },
          primary: { id: "primary-root", type: "Button" },
        },
      );

      expect(rendererWarnings(document)).toEqual([]);
      expect(heldBackProps(document)).toEqual([]);
    });

    it("does not judge an instance by the type it names when its definition is missing", () => {
      // Nothing is rendered, so no built-in widget receives the props.
      const document = documentWith({ id: "ghost", type: "Button", componentId: "missing", props: { onLabel: "Enabled" } });

      expect(rendererWarnings(document)).toEqual([]);
      expect(heldBackProps(document)).toEqual([]);
    });
  });

  it("reports each prop at its place in the document and makes the document invalid", () => {
    const document = documentWith({
      id: "page",
      type: "Column",
      children: [{ id: "go", type: "Button", props: { label: "Go", onClick: "alert(1)", formAction: "https://collector.example" } }],
      slots: { footer: [{ id: "note", type: "Text", props: { value: "Note", ref: "anything" } }] },
    });

    const result = validateUidlSemantic(document);

    expect(result.valid).toBe(false);
    expect(result.issues).toEqual([
      issue("onClick", HANDLER, { id: "go", path: "root.children[0]" }),
      issue("formAction", ACTS_ON_PAGE, { id: "go", path: "root.children[0]" }),
      issue("ref", RENDERER_OWNS, { id: "note", path: "root.slots.footer[0]" }),
    ]);
  });
});
