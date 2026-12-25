import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { actionWithArguments, type Argument } from "../componentParams";
import { renderUIDocument } from "../renderDocument";
import { countRenderedNodes } from "../renderedNodes";
import { createRegistry } from "../../registry/registry";
import { createDocumentState } from "../../state/createDocumentState";
import type { UIDLDefinition, UIDLDocument, UIDLNode } from "../../types";

/** A registry with `Probe`, which keeps the props of each node by its id and runs `click` as a button does. */
function probes() {
  const received = new Map<string, Record<string, unknown>>();
  const renders = new Map<string, number>();

  function Probe(props: Record<string, unknown>) {
    const id = String(props["data-node-id"]);
    received.set(id, props);
    renders.set(id, (renders.get(id) ?? 0) + 1);
    return (
      <div data-testid={id} data-value={String(props.value ?? "")} onClick={props.onClick as () => void}>
        {props.children as ReactNode}
      </div>
    );
  }

  const registry = createRegistry();
  registry.register({ type: "Probe", component: Probe, category: "base", acceptsChildren: true });
  return { registry, propsOf: (id: string) => received.get(id), renders: () => Object.fromEntries(renders) };
}

const probe = (id: string, value: unknown, more: Partial<UIDLNode> = {}): UIDLNode => ({ id, type: "Probe", props: { value }, ...more });
const instance = (id: string, componentId: string, args?: Record<string, unknown>, more: Partial<UIDLNode> = {}): UIDLNode => ({
  id,
  type: "Probe",
  componentId,
  args,
  ...more,
});

function documentOf(children: UIDLNode[], definitions: Record<string, UIDLDefinition>, more: Partial<UIDLDocument> = {}): UIDLDocument {
  return { version: "1.0", id: "params", name: "Params", root: { id: "page", type: "Probe", children }, definitions, ...more };
}

/** Both ways to render a document: as components of their own, and in a single pass. */
const renderers: [string, (document: UIDLDocument, registry: ReturnType<typeof createRegistry>) => ReactNode][] = [
  ["UIDocumentRenderer", (document, registry) => <UIDocumentRenderer document={document} registry={registry} />],
  ["renderUIDocument", (document, registry) => renderUIDocument(document, { registry })],
];

describe.each(renderers)("%s · the parameters of a component", (_name, show) => {
  /** Renders and gives the props each node got, by its id. */
  function propsIn(document: UIDLDocument) {
    const { registry, propsOf } = probes();
    render(<>{show(document, registry)}</>);
    return propsOf;
  }

  const title: UIDLDefinition = { ...probe("title", { $bind: "param.title" }), params: { title: { type: "string", default: "Untitled" } } };

  it("reads what the instance gives, and the default where it gives nothing", () => {
    const propsOf = propsIn(
      documentOf([instance("a", "title", { title: "Orders" }), instance("b", "title"), instance("c", "title", { title: null })], { title }),
    );
    expect(propsOf("a")?.value).toBe("Orders");
    expect(propsOf("b")?.value).toBe("Untitled");
    expect(propsOf("c")?.value).toBe("Untitled");
  });

  it("leaves out a prop whose parameter has neither", () => {
    const definition: UIDLDefinition = { ...probe("x", { $bind: "param.title" }), params: { title: { type: "string" } } };
    expect(propsIn(documentOf([instance("a", "x")], { x: definition }))("a")).not.toHaveProperty("value");
  });

  it("works out an argument where the instance stands", () => {
    const document = documentOf(
      [
        instance("a", "title", { title: { $bind: "state.name" } }),
        instance("b", "title", { title: { $expr: { op: "coalesce", left: { path: "state.none" }, right: { path: "state.name" } } } }),
      ],
      { title },
      { state: { name: "Ayu" } },
    );
    const propsOf = propsIn(document);
    expect(propsOf("a")?.value).toBe("Ayu");
    expect(propsOf("b")?.value).toBe("Ayu");
  });

  it("does not read a value of the state as a binding, however it is shaped", () => {
    const hostile = { $bind: "state.secret" };
    const document = documentOf([instance("a", "title", { title: { $bind: "state.name" } })], { title }, { state: { name: hostile, secret: "s" } });
    expect(propsIn(document)("a")?.value).toEqual(hostile);
  });

  it("reads a path into an argument, and a parameter in an expression and an aggregate", () => {
    const row: UIDLDefinition = {
      ...probe("row", { $bind: "param.row.name" }),
      params: { row: { type: "object" }, lines: { type: "array" } },
      children: [
        probe("shown", "yes", { visibility: { condition: { op: "eq", left: { path: "param.row.open" }, right: { literal: true } } } }),
        probe("hidden", "no", { visibility: { condition: { op: "not", v: { path: "param.row.open" } } } }),
        probe("total", { $expr: { agg: "sum", over: "param.lines", field: "n" } }),
      ],
    };
    const propsOf = propsIn(documentOf([instance("a", "row", { row: { name: "Tea", open: true }, lines: [{ n: 2 }, { n: 3 }] })], { row }));
    expect(propsOf("a")?.value).toBe("Tea");
    expect(propsOf("a__shown")).toBeDefined();
    expect(propsOf("a__hidden")).toBeUndefined();
    expect(propsOf("a__total")?.value).toBe(5);
  });

  it("passes a parameter on, and gives the nodes of an instance the parameters of where they were written", () => {
    const outer: UIDLDefinition = {
      ...probe("outer", { $bind: "param.title" }),
      params: { title: { type: "string" } },
      children: [
        instance("inner", "inner", { title: { $expr: { op: "eq", left: { path: "param.title" }, right: { literal: "Tea" } } } }, {
          children: [probe("given", { $bind: "param.title" })],
        }),
        instance("same", "inner", { title: { $bind: "param.title" } }),
      ],
    };
    const inner: UIDLDefinition = { ...probe("inner-root", { $bind: "param.title" }), params: { title: { type: "string" } } };
    const propsOf = propsIn(documentOf([instance("a", "outer", { title: "Tea" })], { outer, inner }));
    expect(propsOf("a__inner")?.value).toBe(true);
    expect(propsOf("a__same")?.value).toBe("Tea");
    expect(propsOf("a__given")?.value).toBe("Tea");
  });

  it("repeats over the rows of a parameter, or over the data source it names", () => {
    const list: UIDLDefinition = {
      id: "list",
      type: "Probe",
      params: { rows: { type: "array" } },
      children: [probe("row", { $bind: "local.item.name" }, { repeat: { dataSource: { $bind: "param.rows" } } })],
    };
    const named: UIDLDefinition = { ...list, params: { rows: { type: "string" } } };
    const propsOf = propsIn(
      documentOf([instance("a", "list", { rows: [{ name: "x" }, { name: "y" }] }), instance("b", "named", { rows: "products" })], { list, named }, {
        dataSources: { products: [{ name: "p" }] } as never,
      }),
    );
    expect([propsOf("a__row-repeat-0")?.value, propsOf("a__row-repeat-1")?.value]).toEqual(["x", "y"]);
    expect(propsOf("b__row-repeat-0")?.value).toBe("p");
    expect(propsOf("b__row-repeat-1")).toBeUndefined();
  });

  it("gives each row of a repeated instance its own arguments", () => {
    const repeated = instance("a", "title", { title: { $bind: "local.item.name" } }, { repeat: { dataSource: [{ name: "x" }, { name: "y" }] } });
    const propsOf = propsIn(documentOf([repeated], { title }));
    expect([propsOf("a-repeat-0")?.value, propsOf("a-repeat-1")?.value]).toEqual(["x", "y"]);
  });

  it("changes the nodes that the choice of a variant names, below what the instance sets", () => {
    const button: UIDLDefinition = {
      ...probe("button", "b"),
      params: { tone: { type: "string", enum: ["calm", "loud"], default: "calm" }, busy: { type: "boolean" } },
      children: [probe("label", "l")],
      variants: {
        tone: { loud: { button: { props: { size: "lg", value: "LOUD" } }, label: { props: { bold: true } } } },
        busy: { true: { label: { visibility: { condition: { literal: false } } } } },
      },
    };
    const propsOf = propsIn(
      documentOf(
        [instance("a", "button"), instance("b", "button", { tone: "loud" }, { props: { value: "mine" } }), instance("c", "button", { busy: true })],
        { button },
      ),
    );
    expect(propsOf("a")).not.toHaveProperty("size");
    expect(propsOf("b")).toMatchObject({ size: "lg", value: "mine" });
    expect(propsOf("b__label")).toMatchObject({ bold: true });
    expect(propsOf("c__label")).toBeUndefined();
  });

  it("holds a value that was worked out to the rule for bound props", () => {
    const onClick = vi.fn();
    const definition: UIDLDefinition = { id: "x", type: "Probe", props: { onPress: { $bind: "param.press" } }, params: { press: { type: "object" } } };
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const propsOf = propsIn(documentOf([instance("a", "x", { press: { $bind: "state.press" } })], { x: definition }, { state: { press: onClick } }));
    expect(propsOf("a")).not.toHaveProperty("onPress");
  });
});

describe("UIDocumentRenderer · the parameters of a component", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function live(document: UIDLDocument, state: Record<string, unknown> = {}) {
    const { registry, propsOf, renders } = probes();
    const store = createDocumentState(state).getState();
    render(<UIDocumentRenderer document={document} stateStore={store} registry={registry} />);
    return { store, propsOf, renders };
  }

  const title: UIDLDefinition = { ...probe("title", { $bind: "param.title" }), params: { title: { type: "string" } }, children: [probe("inside", "i")] };

  it("follows an argument when the state changes, and renders no other instance again", () => {
    const { store, propsOf, renders } = live(
      documentOf([instance("a", "title", { title: { $bind: "state.a" } }), instance("b", "title", { title: { $bind: "state.b" } })], { title }),
      { a: "1", b: "2" },
    );
    const before = renders();
    act(() => store.setState("a", "3"));
    expect(propsOf("a")?.value).toBe("3");
    expect(renders()).toMatchObject({ a: before.a! + 1, b: before.b!, b__inside: before.b__inside!, page: before.page! });
  });

  it("renders no instance again when a write leaves its arguments as they were", () => {
    const { store, renders } = live(documentOf([instance("a", "title", { title: { $expr: { op: "gt", left: { path: "state.n" }, right: { literal: 10 } } } })], { title }), { n: 1 });
    const before = renders();
    act(() => store.setState("n", 2));
    expect(renders()).toEqual(before);
  });

  it("follows the argument of each row", () => {
    const repeated = instance(
      "a",
      "title",
      { title: { $expr: { op: "add", left: { path: "state.start" }, right: { path: "local.item" } } } },
      { repeat: { dataSource: [1, 2] } },
    );
    const { store, propsOf } = live(documentOf([repeated], { title }), { start: 10 });
    act(() => store.setState("start", 20));
    expect([propsOf("a-repeat-0")?.value, propsOf("a-repeat-1")?.value]).toEqual([21, 22]);
  });

  it("runs the actions an instance gives, among those of the component", () => {
    const button: UIDLDefinition = {
      ...probe("button", "b"),
      params: { onPress: { type: "action" }, path: { type: "string" }, amount: { type: "number", default: 1 } },
      events: {
        onClick: [
          { setState: { path: { $bind: "param.path" }, value: { $bind: "param.amount" } } },
          { $bind: "param.onPress" },
          { if: { condition: { op: "gt", left: { path: "param.amount" }, right: { literal: 5 } }, then: { $bind: "param.onPress" } } },
        ],
      },
    };
    const add = { setState: { path: "state.presses", value: { $expr: { op: "add", left: { path: "state.presses" }, right: { literal: 1 } } } } };
    const { store } = live(
      documentOf(
        [instance("a", "button", { path: "state.a", onPress: [add] }), instance("b", "button", { path: "b", onPress: add, amount: 9 }), instance("c", "button", { path: "c" })],
        { button },
      ),
      { presses: 0 },
    );
    fireEvent.click(screen.getByTestId("a"));
    expect(store.getValue()).toMatchObject({ a: 1, presses: 1 });
    act(() => screen.getByTestId("c").click());
    expect(store.getValue()).toMatchObject({ c: 1, presses: 1 });
    act(() => screen.getByTestId("b").click());
    expect(store.getValue()).toMatchObject({ b: 9, presses: 3 });
  });

  it("passes actions on to the component inside, which can add its own", () => {
    const inner: UIDLDefinition = { ...probe("inner", "i"), params: { onPress: { type: "action" } }, events: { onClick: { $bind: "param.onPress" } as never } };
    const outer: UIDLDefinition = {
      id: "outer",
      type: "Probe",
      params: { onDone: { type: "action" } },
      children: [instance("in", "inner", { onPress: [{ setState: { path: "state.log", value: "outer" } }, { $bind: "param.onDone" }] })],
    };
    const { store } = live(documentOf([instance("a", "outer", { onDone: { setState: { path: "state.done", value: true } } })], { inner, outer }));
    act(() => screen.getByTestId("a__in").click());
    expect(store.getValue()).toMatchObject({ log: "outer", done: true });
  });

  it("does not run actions that come from the state, nor write where the state says", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const button: UIDLDefinition = {
      ...probe("button", "b"),
      params: { onPress: { type: "action" }, path: { type: "string" } },
      events: { onClick: [{ $bind: "param.onPress" }, { setState: { path: { $bind: "param.path" }, value: 1 } }] },
    };
    const { store } = live(documentOf([instance("a", "button", { onPress: { $bind: "state.evil" }, path: { $bind: "state.where" } })], { button }), {
      evil: { setState: { path: "state.pwned", value: true } },
      where: "state.pwned",
    });
    act(() => screen.getByTestId("a").click());
    expect(store.getValue()).not.toHaveProperty("pwned");
  });
});

describe("actionWithArguments", () => {
  const args = new Map<string, Argument>([
    ["written", { kind: "written", value: "w" }],
    ["computed", { kind: "computed", value: "c" }],
  ]);
  const [written, computed, nothing] = ["written", "computed", "nothing"].map((name) => ({ $bind: `param.${name}` }));
  const data = { $expr: { literal: "c" } };

  it("writes a parameter wherever the action works out a value, and data as an expression", () => {
    const payload = { a: written, b: [computed], c: { d: nothing } };
    expect(actionWithArguments({ mutate: { operation: "create", collection: written, id: nothing, payload } }, args)).toEqual({
      mutate: { operation: "create", collection: "w", payload: { a: "w", b: [data], c: { d: { $expr: { literal: null } } } } },
    });
    expect(actionWithArguments({ navigate: { route: computed } }, args)).toEqual({ navigate: { route: data } });
  });

  it("hands data on as it is where it is only sent or shown", () => {
    expect(actionWithArguments({ showSnackbar: { message: computed } }, args)).toEqual({ showSnackbar: { message: "c" } });
    expect(actionWithArguments({ showDialog: { title: written, content: computed } }, args)).toEqual({ showDialog: { title: "w", content: "c" } });
  });

  it("does not take data for what only the document writes", () => {
    expect(actionWithArguments({ api: { url: computed, method: "GET", body: computed, dataSource: computed } }, args)).toEqual({
      api: { url: data, method: "GET", body: "c", dataSource: data },
    });
  });

  it("leaves the value of a setState alone when a parameter is only inside it, as with any binding there", () => {
    const action = { setState: { path: "state.x", value: { a: written } } };
    expect(actionWithArguments(action, args)).toEqual(action);
  });
});

describe("countRenderedNodes · rows that come from a parameter", () => {
  const list: UIDLDefinition = { id: "list", type: "Probe", params: { rows: { type: "array" } }, children: [probe("row", "r", { repeat: { dataSource: { $bind: "param.rows" } } })] };
  const count = (children: UIDLNode[], more: Record<string, unknown> = {}, limit = 1000) =>
    countRenderedNodes({ id: "page", type: "Probe", children }, { definitions: { list }, data: undefined, ...more }, limit);

  it("counts them where they are written, in the state, and in the row the instance is in", () => {
    expect(count([instance("a", "list", { rows: [1, 2, 3] })])).toBe(5);
    expect(count([instance("a", "list", { rows: { $bind: "state.rows" } })], { state: { rows: [1, 2] } })).toBe(4);
    const nested = instance("a", "list", { rows: { $bind: "local.item.lines" } }, { repeat: { dataSource: [{ lines: [1, 2] }, { lines: [1, 2, 3] }] } });
    expect(count([nested])).toBe(1 + 2 + 5);
  });

  it("stops at the limit without looking inside every row", () => {
    const many = Array.from({ length: 100_000 }, () => ({}));
    expect(count([instance("a", "list", { rows: { $bind: "state.rows" } })], { state: { rows: many } }, 50)).toBeGreaterThan(50);
  });
});
