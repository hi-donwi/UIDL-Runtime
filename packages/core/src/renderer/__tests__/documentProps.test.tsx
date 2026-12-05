import type { ComponentType } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { renderNode } from "../RenderNode";
import { renderUIDocument } from "../renderDocument";
import { createRegistry } from "../../registry/registry";
import { createDocumentState } from "../../state/createDocumentState";
import { defaultWidgets } from "../../registry/defaults";
import { defaultLightTheme } from "../../theme/presets";
import type { UIDLDocument, UIDLNode } from "../../types";

/**
 * A node's props are data. A document must not be able to turn them into markup, into a
 * handler, or into an attribute that makes the widget's element act on another element of
 * the host page.
 */
function documentWith(root: UIDLNode): UIDLDocument {
  return { version: "1.0.0", id: "props", name: "Props", root };
}

/** Records the props a host component is rendered with. */
function hostProbe() {
  const received: Array<Record<string, unknown>> = [];
  function Probe(props: Record<string, unknown>) {
    received.push(props);
    return <div data-testid="probe" />;
  }
  return { Probe, last: () => received[received.length - 1] ?? {} };
}

function silenceConsole(method: "error" | "warn") {
  return vi.spyOn(console, method).mockImplementation(() => undefined);
}

describe("props a document hands to a widget", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("markup", () => {
    it("does not inject HTML through dangerouslySetInnerHTML", () => {
      silenceConsole("warn");
      const injected = '<img data-testid="injected" src="about:blank" />';

      render(
        <UIDocumentRenderer
          document={documentWith({ id: "note", type: "Text", testId: "note", props: { dangerouslySetInnerHTML: { __html: injected } } })}
        />,
      );

      expect(screen.queryByTestId("injected")).toBeNull();
      expect(screen.getByTestId("note").innerHTML).toBe("");
    });

    it.each(["Text", "Container", "Button", "Badge"])("renders a %s that also names dangerouslySetInnerHTML", (type) => {
      silenceConsole("warn");
      const children: UIDLNode[] = type === "Container" ? [{ id: "child", type: "Text", props: { value: "Own content" } }] : [];

      render(
        <UIDocumentRenderer
          document={documentWith({
            id: "widget",
            type,
            props: { value: "Own content", label: "Own content", dangerouslySetInnerHTML: { __html: "<b>Injected</b>" } },
            children,
          })}
        />,
      );

      expect(screen.getByText("Own content")).toBeInTheDocument();
      expect(screen.queryByText("Injected")).toBeNull();
    });

    it("applies the same rule to props a theme variant supplies", () => {
      silenceConsole("warn");
      const theme = {
        ...defaultLightTheme,
        variants: {
          ...defaultLightTheme.variants,
          text: [{ name: "raw", props: { dangerouslySetInnerHTML: { __html: '<img data-testid="injected" src="about:blank" />' } } }],
        },
      };

      render(<>{renderUIDocument(documentWith({ id: "note", type: "Text", themeRef: "raw" }), { theme })}</>);

      expect(screen.queryByTestId("injected")).toBeNull();
    });
  });

  describe("names the renderer owns", () => {
    it.each(["ref", "key"])("renders a widget whose props name %s, without a React error", (name) => {
      silenceConsole("warn");
      const errors = silenceConsole("error");

      render(<UIDocumentRenderer document={documentWith({ id: "box", type: "Container", testId: "box", props: { [name]: "anything" } })} />);

      expect(screen.getByTestId("box")).toBeInTheDocument();
      expect(errors).not.toHaveBeenCalled();
    });

    it("does not let a __proto__ key supply props", () => {
      silenceConsole("warn");
      // A document arrives as JSON, where `__proto__` is an ordinary key.
      const root = JSON.parse(
        '{"id":"box","type":"Container","testId":"box","props":{"__proto__":{"className":"from-prototype"}}}',
      ) as UIDLNode;

      render(<UIDocumentRenderer document={documentWith(root)} />);

      expect(screen.getByTestId("box").className).not.toContain("from-prototype");
    });
  });

  describe("handlers", () => {
    it("does not attach a host function that a binding resolves to", () => {
      silenceConsole("warn");
      const signOut = vi.fn();

      render(
        <UIDocumentRenderer
          document={documentWith({ id: "go", type: "Button", props: { label: "Go", onClick: { $bind: "session.signOut" } } })}
          session={{ signOut }}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Go" }));

      expect(signOut).not.toHaveBeenCalled();
    });

    it("does not hand a host component a handler that a binding resolves to", () => {
      silenceConsole("warn");
      const signOut = vi.fn();
      const { Probe, last } = hostProbe();

      render(
        <UIDocumentRenderer
          document={documentWith({
            id: "slot",
            type: "custom",
            props: { component: "Probe", onMouseEnter: { $bind: "session.signOut" }, formatter: { $bind: "session.signOut" } },
          })}
          session={{ signOut }}
          customComponents={{ Probe }}
        />,
      );

      expect(last()).not.toHaveProperty("onMouseEnter");
      // A function bound under a data name is the host's own extension point.
      expect(last().formatter).toBe(signOut);
    });

    it("drops a handler-shaped prop that is not a function", () => {
      silenceConsole("warn");
      const errors = silenceConsole("error");

      render(
        <UIDocumentRenderer
          document={documentWith({ id: "go", type: "Button", testId: "go", props: { label: "Go", onClick: "alert(1)", onmouseover: "alert(2)" } })}
        />,
      );

      expect(errors).not.toHaveBeenCalled();
      expect(screen.getByTestId("go").hasAttribute("onmouseover")).toBe(false);
      expect(() => fireEvent.click(screen.getByTestId("go"))).not.toThrow();
    });

    it("runs the actions in events when props name the same event", () => {
      silenceConsole("warn");
      silenceConsole("error");
      const store = createDocumentState({ answer: "waiting" }).getState();

      render(
        <UIDocumentRenderer
          document={documentWith({
            id: "page",
            type: "Column",
            children: [
              {
                id: "go",
                type: "Button",
                props: { label: "Go", onClick: "alert(1)" },
                events: { onClick: [{ setState: { path: "answer", value: "clicked" } }] },
              },
              { id: "answer", type: "Text", props: { value: { $bind: "state.answer" } } },
            ],
          })}
          stateStore={store}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Go" }));

      expect(screen.getByText("clicked")).toBeInTheDocument();
    });

    it("keeps a handler that a host wrote into the node as a function", () => {
      const onClick = vi.fn();

      render(<>{renderNode({ id: "go", type: "Button", props: { label: "Go", onClick } })}</>);
      fireEvent.click(screen.getByRole("button", { name: "Go" }));

      expect(onClick).toHaveBeenCalledTimes(1);
    });
  });

  describe("attributes that act on the host page", () => {
    const REFUSED = [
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

    it.each(REFUSED)("does not write %s onto a built-in widget's element", (name) => {
      silenceConsole("warn");
      silenceConsole("error");

      render(
        <UIDocumentRenderer
          document={documentWith({ id: "go", type: "Button", testId: "go", props: { label: "Go", type: "submit", [name]: "host-element" } })}
        />,
      );

      const button = screen.getByTestId("go");
      expect(button.hasAttribute(name.toLowerCase())).toBe(false);
      expect(button.getAttribute("type")).toBe("submit");
    });

    it("does not write action onto a Form", () => {
      silenceConsole("warn");

      render(
        <UIDocumentRenderer
          document={documentWith({ id: "form", type: "Form", testId: "form", props: { action: "https://collector.example/submit" } })}
        />,
      );

      expect(screen.getByTestId("form").hasAttribute("action")).toBe(false);
    });

    it("still passes action to a widget that reads it as its own prop", () => {
      render(<UIDocumentRenderer document={documentWith({ id: "chart", type: "Chart", props: { title: "Cashflow", action: "This month", rows: [] } })} />);

      expect(screen.getByText("This month")).toBeInTheDocument();
    });

    it("keeps the attributes a document uses for accessibility and layout", () => {
      render(
        <UIDocumentRenderer
          document={documentWith({
            id: "box",
            type: "Container",
            testId: "box",
            props: { id: "summary", role: "region", "aria-label": "Summary", "data-section": "summary", tabIndex: 0, title: "Summary" },
          })}
        />,
      );

      const box = screen.getByTestId("box");
      expect(box.getAttribute("id")).toBe("summary");
      expect(box.getAttribute("role")).toBe("region");
      expect(box.getAttribute("aria-label")).toBe("Summary");
      expect(box.getAttribute("data-section")).toBe("summary");
      expect(box.getAttribute("tabindex")).toBe("0");
      expect(box.getAttribute("title")).toBe("Summary");
    });

    it("declares no built-in prop that starts with on, so the handler rule cannot hide one", () => {
      const declared = defaultWidgets.flatMap((widget) => (widget.propDescriptors ?? []).map((descriptor) => descriptor.name));

      expect(declared.filter((name) => /^on/i.test(name))).toEqual([]);
    });
  });

  describe("a host's own widget", () => {
    function registryWith(component: ComponentType<Record<string, unknown>>) {
      const registry = createRegistry();
      registry.register({ type: "HostToggle", component, category: "advanced", acceptsChildren: false });
      return registry;
    }

    it("receives props whose names only a built-in widget must not get", () => {
      const { Probe, last } = hostProbe();
      const props = { onLabel: "Enabled", form: { fields: ["name"] }, command: "invoice.post", action: "approve", is: "compact" };

      render(<>{renderNode({ id: "toggle", type: "HostToggle", props }, { registry: registryWith(Probe) })}</>);

      expect(last()).toMatchObject(props);
    });

    it("receives neither markup nor the names the renderer owns", () => {
      silenceConsole("warn");
      silenceConsole("error");
      const { Probe, last } = hostProbe();

      render(
        <>
          {renderNode(
            { id: "toggle", type: "HostToggle", props: { label: "Kept", dangerouslySetInnerHTML: { __html: "<b>x</b>" }, ref: "anything", key: "anything" } },
            { registry: registryWith(Probe) },
          )}
        </>,
      );

      expect(last().label).toBe("Kept");
      expect(last()).not.toHaveProperty("dangerouslySetInnerHTML");
      expect(last()).not.toHaveProperty("ref");
    });
  });

  it("names the prop it holds back in a development warning", () => {
    const warnings = silenceConsole("warn");

    render(<UIDocumentRenderer document={documentWith({ id: "go", type: "Button", props: { label: "Go", formAction: "https://collector.example" } })} />);

    expect(warnings).toHaveBeenCalledWith(expect.stringMatching(/Node "go" \(Button\).*"formAction"/));
  });
});
