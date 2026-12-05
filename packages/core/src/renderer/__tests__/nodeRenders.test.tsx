import { describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import type { CSSProperties, ReactNode } from "react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import type { DocumentErrorReport } from "../documentErrors";
import { createRegistry } from "../../registry/registry";
import { createDocumentState } from "../../state/createDocumentState";
import { defaultLightTheme } from "../../theme/presets";
import { ERROR_CODES } from "../../errors/errors";
import type { UIDLDocument, UIDLNode } from "../../types";

/**
 * A registry with one more widget, `Probe`, which counts how often the widget of each node
 * renders and keeps the props it rendered with last.
 */
function probes() {
  const renders = new Map<string, number>();
  const received = new Map<string, Record<string, unknown>>();

  function Probe(props: Record<string, unknown>) {
    const id = String(props["data-node-id"]);
    renders.set(id, (renders.get(id) ?? 0) + 1);
    received.set(id, props);
    return (
      <div data-testid={id} data-value={String(props.value ?? "")} style={props.style as CSSProperties | undefined}>
        {props.children as ReactNode}
      </div>
    );
  }

  const registry = createRegistry();
  registry.register({ type: "Probe", component: Probe, category: "base", acceptsChildren: true });
  return {
    registry,
    /** How often the widget of each node has rendered so far, by node id. */
    counts: (): Record<string, number> => Object.fromEntries(renders),
    propsOf: (id: string) => received.get(id),
  };
}

function documentOf(root: UIDLNode, more: Partial<UIDLDocument> = {}): UIDLDocument {
  return { version: "1.0.0", id: "renders", name: "Renders", root, ...more };
}

describe("UIDocumentRenderer · what a state write renders", () => {
  it("renders again the node whose binding the write changes, and no other", () => {
    const { registry, counts } = probes();
    const store = createDocumentState({ a: "a0", b: "b0" }).getState();
    const document = documentOf({
      id: "root",
      type: "Probe",
      children: [
        { id: "reads-a", type: "Probe", props: { value: { $bind: "state.a" } } },
        { id: "reads-b", type: "Probe", props: { value: { $bind: "state.b" } } },
        { id: "fixed", type: "Probe", props: { value: "fixed" } },
      ],
    });
    render(<UIDocumentRenderer document={document} stateStore={store} registry={registry} />);
    const before = counts();

    act(() => store.setState("a", "a1"));

    expect(screen.getByTestId("reads-a")).toHaveAttribute("data-value", "a1");
    expect(counts()).toEqual({ ...before, "reads-a": before["reads-a"] + 1 });
  });

  it("renders nothing for a write that no node reads", () => {
    const { registry, counts } = probes();
    const store = createDocumentState({ a: "a0" }).getState();
    const document = documentOf({
      id: "root",
      type: "Probe",
      children: [
        { id: "reads-a", type: "Probe", props: { value: { $bind: "state.a" } } },
        { id: "fixed", type: "Probe", props: { value: "fixed" } },
      ],
    });
    render(<UIDocumentRenderer document={document} stateStore={store} registry={registry} />);
    const before = counts();

    act(() => store.setState("unread", 1));

    expect(counts()).toEqual(before);
  });

  it("renders again the item of a repeat that changes, and not the others", () => {
    const { registry, counts } = probes();
    const store = createDocumentState({
      $data: { people: { rows: [{ name: "Ana" }, { name: "Budi" }, { name: "Citra" }] } },
    }).getState();
    const document = documentOf(
      {
        id: "list",
        type: "Probe",
        children: [
          {
            id: "person",
            type: "Probe",
            props: { value: { $bind: "local.person.name" } },
            repeat: { dataSource: "people", itemName: "person" },
          },
        ],
      },
      { dataSources: { people: { $query: { collection: "Person" } } } },
    );
    render(<UIDocumentRenderer document={document} stateStore={store} registry={registry} />);
    expect(screen.getByTestId("person-repeat-1")).toHaveAttribute("data-value", "Budi");
    const before = counts();

    act(() => store.setState("$data.people.rows.1.name", "Bayu"));

    expect(screen.getByTestId("person-repeat-1")).toHaveAttribute("data-value", "Bayu");
    expect(counts()).toEqual({ ...before, "person-repeat-1": before["person-repeat-1"] + 1 });
  });

  it("shows and hides a node as the state its condition reads changes, and renders nothing else", () => {
    const { registry, counts } = probes();
    const store = createDocumentState({ open: false }).getState();
    const document = documentOf({
      id: "root",
      type: "Probe",
      children: [
        { id: "maybe", type: "Probe", props: { value: "shown" }, visibility: { condition: { path: "state.open" } } },
        { id: "fixed", type: "Probe", props: { value: "fixed" } },
      ],
    });
    render(<UIDocumentRenderer document={document} stateStore={store} registry={registry} />);
    expect(screen.queryByTestId("maybe")).toBeNull();
    const before = counts();

    act(() => store.setState("open", true));

    expect(screen.getByTestId("maybe")).toHaveAttribute("data-value", "shown");
    expect(counts()).toEqual({ ...before, maybe: 1 });

    act(() => store.setState("open", false));

    expect(screen.queryByTestId("maybe")).toBeNull();
  });

  it("hands a node the rows of its query source, the same list until they change", () => {
    const { registry, counts, propsOf } = probes();
    const store = createDocumentState({}).getState();
    const document = documentOf(
      {
        id: "root",
        type: "Probe",
        children: [{ id: "table", type: "Probe", props: { dataSource: "people" } }],
      },
      { dataSources: { people: { $query: { collection: "Person" } } } },
    );
    render(<UIDocumentRenderer document={document} stateStore={store} registry={registry} />);
    expect(propsOf("table")?.rows).toEqual([]);
    const before = counts();

    act(() => store.setState("unread", 1));

    expect(counts()).toEqual(before);

    act(() => store.setState("$data.people.rows", [{ name: "Ana" }]));

    expect(propsOf("table")?.rows).toBe(store.getValue("$data.people.rows"));
    expect(propsOf("table")?.rows).toEqual([{ name: "Ana" }]);
  });

  it("gives a custom component the whole state on every write", () => {
    const { registry } = probes();
    const seen: unknown[] = [];
    function Watcher(props: Record<string, unknown>) {
      seen.push(props.state);
      return <div data-testid="watcher" />;
    }
    const customComponents = { Watcher };
    const store = createDocumentState({ a: "a0" }).getState();
    const document = documentOf({
      id: "root",
      type: "Probe",
      children: [{ id: "watcher", type: "custom", props: { component: "Watcher" } }],
    });
    render(
      <UIDocumentRenderer document={document} stateStore={store} registry={registry} customComponents={customComponents} />,
    );

    act(() => store.setState("unread", 1));

    expect(seen[seen.length - 1]).toBe(store.getValue());
  });

  it("keeps the theme's CSS variables on the root's element when the root renders again", () => {
    const { registry } = probes();
    const store = createDocumentState({ a: "a0" }).getState();
    const document = documentOf({ id: "root", type: "Probe", props: { value: { $bind: "state.a" } } });
    render(<UIDocumentRenderer document={document} stateStore={store} registry={registry} theme={defaultLightTheme} />);

    act(() => store.setState("a", "a1"));

    const root = screen.getByTestId("root");
    expect(root).toHaveAttribute("data-value", "a1");
    expect(root).toHaveStyle({ "--color-primary": "#4B39EF" });
  });

  it("tells onError about a node it cannot render once a write brings that node on screen", () => {
    const { registry } = probes();
    const reports: DocumentErrorReport[] = [];
    const store = createDocumentState({ open: false }).getState();
    const document = documentOf({
      id: "root",
      type: "Probe",
      children: [
        {
          id: "panel",
          type: "Probe",
          visibility: { condition: { path: "state.open" } },
          children: [{ id: "unknown", type: "NoSuchWidget" }],
        },
      ],
    });
    render(
      <UIDocumentRenderer document={document} stateStore={store} registry={registry} onError={(report) => reports.push(report)} />,
    );
    expect(reports).toEqual([]);

    act(() => store.setState("open", true));

    expect(reports).toEqual([
      expect.objectContaining({ code: ERROR_CODES.UNSUPPORTED_COMPONENT, nodeId: "unknown", fatal: false }),
    ]);
  });

  it("tells onError again about a node it cannot render when the document gets another id", () => {
    const { registry } = probes();
    const reports: DocumentErrorReport[] = [];
    const onError = (report: DocumentErrorReport) => reports.push(report);
    const store = createDocumentState({}).getState();
    const root: UIDLNode = { id: "root", type: "Probe", children: [{ id: "unknown", type: "NoSuchWidget" }] };
    const { rerender } = render(
      <UIDocumentRenderer document={documentOf(root, { id: "first" })} stateStore={store} registry={registry} onError={onError} />,
    );

    rerender(
      <UIDocumentRenderer document={documentOf(root, { id: "second" })} stateStore={store} registry={registry} onError={onError} />,
    );

    expect(reports.map((report) => report.nodeId)).toEqual(["unknown", "unknown"]);
  });
});
