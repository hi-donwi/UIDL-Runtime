import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  Editor,
  NodeSchema,
  buildGuardedPreviewEffects,
  containsUnsafeMarkupOrScript,
  createRegistry,
  filterAllowedWidgets,
  isCommandAllowed,
  isSectionAllowed,
  isWidgetAllowed,
  type EditorDocumentChangeEvent,
  type EditorEffectBlockedEvent,
  type EditorRevisionConflictEvent,
  type UIDLDocument,
} from "../../index";

function makeDoc(overrides?: Partial<UIDLDocument>): UIDLDocument {
  return {
    version: "1.0.0",
    id: "contract-doc",
    name: "Contract Doc",
    state: { status: "idle" },
    root: {
      id: "root",
      type: "Container",
      props: {},
      style: {},
      children: [
        {
          id: "title-node",
          type: "Text",
          testId: "title-display",
          props: { value: "Hello" },
        },
        {
          id: "run-cmd-btn",
          type: "Button",
          testId: "run-cmd-btn",
          props: { label: "Run Command" },
          events: {
            onClick: [{ command: { name: "orders.submit", payload: { id: 1 } } }],
          },
        },
        {
          id: "blocked-cmd-btn",
          type: "Button",
          testId: "blocked-cmd-btn",
          props: { label: "Blocked Command" },
          events: {
            onClick: [{ command: { name: "admin.purge", payload: {} } }],
          },
        },
      ],
    },
    ...overrides,
  };
}

describe("public NodeSchema export", () => {
  it("validates nested valid nodes including children and slots", () => {
    const valid = {
      id: "root",
      type: "Container",
      props: { gap: 4 },
      children: [{ id: "child-1", type: "Text", props: { value: "Safe text" } }],
      slots: { header: [{ id: "hdr", type: "Text", props: { value: "Header" } }] },
    };

    expect(NodeSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects malformed node structures", () => {
    expect(NodeSchema.safeParse({ type: "Text" }).success).toBe(false);
    expect(NodeSchema.safeParse({ id: "n1" }).success).toBe(false);
    expect(NodeSchema.safeParse({ id: 123, type: "Text" }).success).toBe(false);
    expect(
      NodeSchema.safeParse({
        id: "root",
        type: "Container",
        children: [{ id: "bad" }],
      }).success,
    ).toBe(false);
    expect(
      NodeSchema.safeParse({
        id: "n1",
        type: "Text",
        visibility: { breakpoints: ["invalid-bp"] },
      }).success,
    ).toBe(false);
  });

  it("pairs with public unsafe markup predicate for script/HTML rejection", () => {
    expect(containsUnsafeMarkupOrScript("<script>alert(1)</script>")).toBe(true);
    expect(containsUnsafeMarkupOrScript("javascript:alert(1)")).toBe(true);
    expect(containsUnsafeMarkupOrScript("Plain safe label")).toBe(false);
  });
});

describe("Editor controlled document and external revision contract", () => {
  it("emits { document, baseRevision } without drifting when host rejects edit", async () => {
    const user = userEvent.setup();
    const doc = makeDoc();
    const changes: EditorDocumentChangeEvent[] = [];
    const onDocumentChange = vi.fn((event: EditorDocumentChangeEvent) => {
      changes.push(event);
    });

    render(
      <Editor
        document={doc}
        revision="rev-1"
        onDocumentChange={onDocumentChange}
      />,
    );

    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Redo" })).toBeDisabled();

    await user.click(screen.getByTestId("title-display"));
    const nameInput = screen.getByPlaceholderText("Node name");
    fireEvent.change(nameInput, { target: { value: "Edited Title" } });

    expect(onDocumentChange).toHaveBeenCalledTimes(1);
    expect(changes[0].baseRevision).toBe("rev-1");
    expect(changes[0].document.root.children?.[0].name).toBe("Edited Title");
    // Host did not update controlled document prop, so editor must stay on original value.
    expect(screen.queryByText("Edited Title")).not.toBeInTheDocument();
    expect(screen.getAllByText("title-node")).toHaveLength(1);
  });

  it("resyncs cleanly on external revision updates without firing conflict when idle", async () => {
    const user = userEvent.setup();
    const onRevisionConflict = vi.fn();
    const docV1 = makeDoc();

    const { rerender } = render(
      <Editor
        document={docV1}
        revision={1}
        onRevisionConflict={onRevisionConflict}
      />,
    );

    await user.click(screen.getByTestId("title-display"));
    expect(screen.getByDisplayValue("title-node")).toBeInTheDocument();

    const docV2: UIDLDocument = {
      ...docV1,
      root: {
        ...docV1.root,
        children: [
          {
            id: "remote-only",
            type: "Text",
            testId: "remote-display",
            props: { value: "From remote" },
          },
        ],
      },
    };

    rerender(
      <Editor
        document={docV2}
        revision={2}
        onRevisionConflict={onRevisionConflict}
      />,
    );

    expect(onRevisionConflict).not.toHaveBeenCalled();
    expect(screen.getByTestId("remote-display")).toHaveTextContent("From remote");
    // Previously selected node was removed externally; panel falls back cleanly.
    expect(screen.getByText("Select a node to edit its properties.")).toBeInTheDocument();
  });

  it("reports revision conflict when external revision diverges from pending local edit", async () => {
    const user = userEvent.setup();
    const docV1 = makeDoc();
    const onDocumentChange = vi.fn();
    const conflicts: EditorRevisionConflictEvent[] = [];
    const onRevisionConflict = vi.fn((event: EditorRevisionConflictEvent) => {
      conflicts.push(event);
    });

    const { rerender } = render(
      <Editor
        document={docV1}
        revision={1}
        onDocumentChange={onDocumentChange}
        onRevisionConflict={onRevisionConflict}
      />,
    );

    await user.click(screen.getByTestId("title-display"));
    fireEvent.change(screen.getByPlaceholderText("Node name"), {
      target: { value: "Local Draft" },
    });

    const remoteDoc: UIDLDocument = {
      ...docV1,
      root: {
        ...docV1.root,
        children: [
          {
            id: "title-node",
            type: "Text",
            name: "Remote Winner",
            testId: "title-display",
            props: { value: "Remote" },
          },
        ],
      },
    };

    rerender(
      <Editor
        document={remoteDoc}
        revision={2}
        onDocumentChange={onDocumentChange}
        onRevisionConflict={onRevisionConflict}
      />,
    );

    await waitFor(() => expect(onRevisionConflict).toHaveBeenCalledTimes(1));
    expect(conflicts[0]).toEqual({
      expectedRevision: 1,
      currentRevision: 2,
      document: remoteDoc,
    });
    expect(screen.getByTestId("title-display")).toHaveTextContent("Remote");
  });

  it("does not fire conflict when host accepts the emitted edit", async () => {
    const user = userEvent.setup();
    const docV1 = makeDoc();
    let latestDoc = docV1;
    const onRevisionConflict = vi.fn();

    const { rerender } = render(
      <Editor
        document={docV1}
        revision={1}
        onDocumentChange={({ document }) => {
          latestDoc = document;
        }}
        onRevisionConflict={onRevisionConflict}
      />,
    );

    await user.click(screen.getByTestId("title-display"));
    fireEvent.change(screen.getByPlaceholderText("Node name"), {
      target: { value: "Accepted Name" },
    });

    rerender(
      <Editor
        document={latestDoc}
        revision={2}
        onRevisionConflict={onRevisionConflict}
      />,
    );

    expect(onRevisionConflict).not.toHaveBeenCalled();
    expect(screen.getByText("Accepted Name")).toBeInTheDocument();
  });
});

describe("Editor registry and capabilities fail-closed filtering", () => {
  it("filters widgets via registry and capabilities allowlist", () => {
    const registry = createRegistry();
    expect(isWidgetAllowed("NonExistentWidget", registry)).toBe(false);
    expect(isWidgetAllowed("Text", registry, { widgets: ["Container"] })).toBe(false);
    expect(isWidgetAllowed("Container", registry, { widgets: ["Container"] })).toBe(true);
    expect(isCommandAllowed("admin.purge", { commands: ["orders.submit"] })).toBe(false);
    expect(isCommandAllowed("orders.submit", { commands: ["orders.submit"] })).toBe(true);
    expect(isSectionAllowed("script", { sections: ["hero", "list"] })).toBe(false);

    const allowed = filterAllowedWidgets(registry, { widgets: ["Container", "Text", "Unknown"] });
    expect(allowed.map((widget) => widget.type).sort()).toEqual(["Container", "Text"]);
  });

  it("shows only allowlisted widgets in Editor palette and blocks empty allowlist", () => {
    const { rerender } = render(
      <Editor
        document={makeDoc()}
        capabilities={{ widgets: ["Container", "Text"] }}
      />,
    );

    expect(screen.getByText("2 components available")).toBeInTheDocument();
    expect(screen.getByTitle("Container")).toBeInTheDocument();
    expect(screen.getByTitle("Text")).toBeInTheDocument();
    expect(screen.queryByTitle("Button")).not.toBeInTheDocument();

    rerender(<Editor document={makeDoc()} capabilities={{ widgets: [] }} />);
    expect(screen.getByText("0 components available")).toBeInTheDocument();
  });

  it("allows only allowlisted preview commands and reports blocked commands", async () => {
    const user = userEvent.setup();
    const commandHandler = vi.fn(async () => ({ ok: true }));
    const blocked: EditorEffectBlockedEvent[] = [];

    render(
      <Editor
        document={makeDoc()}
        capabilities={{ commands: ["orders.submit"] }}
        commandHandler={commandHandler}
        onEffectBlocked={(event) => blocked.push(event)}
      />,
    );

    await user.click(screen.getByTestId("run-cmd-btn"));
    await waitFor(() => expect(commandHandler).toHaveBeenCalledTimes(1));

    await user.click(screen.getByTestId("blocked-cmd-btn"));
    await waitFor(() => expect(blocked).toHaveLength(1));
    expect(commandHandler).toHaveBeenCalledTimes(1);
    expect(blocked[0].effect).toBe("command");
    expect(blocked[0].detail).toBe("admin.purge");
  });
});

describe("Editor effectsDisabled mode", () => {
  it("prevents preview commands and file save while invoking onEffectBlocked", async () => {
    const user = userEvent.setup();
    const commandHandler = vi.fn(async () => ({ ok: true }));
    const blocked: EditorEffectBlockedEvent[] = [];

    render(
      <Editor
        document={makeDoc()}
        effectsDisabled
        commandHandler={commandHandler}
        onEffectBlocked={(event) => blocked.push(event)}
      />,
    );

    await user.click(screen.getByTestId("run-cmd-btn"));
    await waitFor(() => expect(blocked.some((e) => e.effect === "command")).toBe(true));
    expect(commandHandler).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(blocked.some((e) => e.effect === "save")).toBe(true);
  });

  it("blocks mutate, download, api, and navigate in guarded preview effects", async () => {
    const mutationHandler = vi.fn(async () => ({}));
    const downloadHandler = vi.fn(async () => ({ filename: "a.csv" }));
    const onRouteChange = vi.fn();
    const blocked: EditorEffectBlockedEvent[] = [];

    const guarded = buildGuardedPreviewEffects({
      mutationHandler,
      downloadHandler,
      apiAllowlist: ["api.example.com"],
      onRouteChange,
      effectsDisabled: true,
      onEffectBlocked: (event) => blocked.push(event),
    });

    await expect(
      guarded.mutationHandler?.({ collection: "orders", operation: "create", payload: {} }),
    ).rejects.toThrow(/disabled/i);
    await expect(
      guarded.downloadHandler?.({ url: "https://example.com/a.csv", filename: "a.csv" }),
    ).rejects.toThrow(/disabled/i);
    const allowedApi =
      typeof guarded.apiAllowlist === "function"
        ? guarded.apiAllowlist(new URL("https://api.example.com/v1/orders"))
        : false;
    guarded.onRouteChange?.("/orders");

    expect(allowedApi).toBe(false);
    expect(mutationHandler).not.toHaveBeenCalled();
    expect(downloadHandler).not.toHaveBeenCalled();
    expect(onRouteChange).not.toHaveBeenCalled();
    expect(blocked.map((event) => event.effect)).toEqual([
      "mutate",
      "download",
      "api",
      "navigate",
    ]);
  });
});
