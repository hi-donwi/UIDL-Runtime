import { afterEach, describe, it, expect } from "vitest";
import { createDocumentState, getByPath, InvalidStatePathError, setByPath, withValueAt } from "../createDocumentState";
import { ERROR_CODES } from "../../errors/errors";

describe("createDocumentState", () => {
  it("initializes with empty state by default", () => {
    const store = createDocumentState();
    expect(store.getState().state).toEqual({});
  });

  it("initializes with provided state", () => {
    const store = createDocumentState({ count: 5, name: "test" });
    expect(store.getState().state).toEqual({ count: 5, name: "test" });
  });

  it("getValue returns full state when called without path", () => {
    const store = createDocumentState({ a: 1 });
    expect(store.getState().getValue()).toEqual({ a: 1 });
  });

  it("getValue returns nested value by path", () => {
    const store = createDocumentState({ user: { name: "Alice" } });
    expect(store.getState().getValue("user.name")).toBe("Alice");
  });

  it("getValue returns undefined for missing path", () => {
    const store = createDocumentState({ a: 1 });
    expect(store.getState().getValue("missing")).toBeUndefined();
    expect(store.getState().getValue("a.b.c")).toBeUndefined();
  });

  it("setState sets value at top-level path", () => {
    const store = createDocumentState({ a: 1 });
    store.getState().setState("b", 2);
    expect(store.getState().state).toEqual({ a: 1, b: 2 });
  });

  it("setState sets value at nested path", () => {
    const store = createDocumentState({});
    store.getState().setState("user.name", "Alice");
    expect(store.getState().state).toEqual({ user: { name: "Alice" } });
  });

  it("setState overwrites existing nested values", () => {
    const store = createDocumentState({ user: { name: "Alice", age: 30 } });
    store.getState().setState("user.name", "Bob");
    expect(store.getState().state).toEqual({ user: { name: "Bob", age: 30 } });
  });

  it("resetState restores initial snapshot", () => {
    const store = createDocumentState({ count: 1 });
    store.getState().setState("count", 2);
    expect(store.getState().state.count).toBe(2);
    store.getState().resetState();
    expect(store.getState().state.count).toBe(1);
  });

  it("is isolated per store instance", () => {
    const storeA = createDocumentState({ a: 1 });
    const storeB = createDocumentState({ b: 2 });
    expect(storeA.getState().state).toEqual({ a: 1 });
    expect(storeB.getState().state).toEqual({ b: 2 });
  });
});

describe("getByPath", () => {
  it("returns top-level value", () => {
    expect(getByPath({ a: 1 }, "a")).toBe(1);
  });

  it("returns nested value", () => {
    expect(getByPath({ user: { name: "Alice" } }, "user.name")).toBe("Alice");
  });

  it("returns undefined for missing key", () => {
    expect(getByPath({ a: 1 }, "missing")).toBeUndefined();
  });

  it("returns undefined when intermediate is not an object", () => {
    expect(getByPath({ a: 1 }, "a.b")).toBeUndefined();
  });
});

describe("setByPath", () => {
  it("sets top-level value", () => {
    const obj: Record<string, unknown> = {};
    setByPath(obj, "a", 1);
    expect(obj).toEqual({ a: 1 });
  });

  it("sets nested value creating intermediate objects", () => {
    const obj: Record<string, unknown> = {};
    setByPath(obj, "user.name", "Alice");
    expect(obj).toEqual({ user: { name: "Alice" } });
  });

  it("overwrites existing nested value", () => {
    const obj: Record<string, unknown> = { user: { name: "Alice", age: 30 } };
    setByPath(obj, "user.name", "Bob");
    expect(obj).toEqual({ user: { name: "Bob", age: 30 } });
  });
});

describe("a write changes no object that the store was given or has handed out", () => {
  const invoice = () => ({
    form: { customer: "Andalan", address: { city: "Bandung" } },
    filters: { status: "open" },
    lines: [{ item: "Paper", qty: 1 }, { item: "Ink", qty: 2 }],
  });

  it("leaves the initial state as it was", () => {
    const initial = invoice();
    const store = createDocumentState(initial);

    store.getState().setState("form.customer", "Berkah");
    store.getState().setState("form.address.city", "Medan");
    store.getState().setState("lines.0.qty", 5);

    expect(initial).toEqual(invoice());
  });

  it("leaves a state that was read earlier as it was", () => {
    const store = createDocumentState(invoice());
    const before = store.getState().getValue() as ReturnType<typeof invoice>;

    store.getState().setState("form.customer", "Berkah");

    expect(before.form.customer).toBe("Andalan");
    expect(store.getState().getValue("form.customer")).toBe("Berkah");
  });

  it("replaces the objects along the path and keeps every other value as the same object", () => {
    const store = createDocumentState(invoice());
    const before = store.getState().getValue() as ReturnType<typeof invoice>;

    store.getState().setState("form.customer", "Berkah");
    const after = store.getState().getValue() as ReturnType<typeof invoice>;

    expect(after).not.toBe(before);
    expect(after.form).not.toBe(before.form);
    expect(after.form.address).toBe(before.form.address);
    expect(after.filters).toBe(before.filters);
    expect(after.lines).toBe(before.lines);
  });

  it("writes into an element of a list and keeps the list a list", () => {
    const store = createDocumentState(invoice());
    const before = store.getState().getValue() as ReturnType<typeof invoice>;

    store.getState().setState("lines.1.qty", 7);
    const after = store.getState().getValue() as ReturnType<typeof invoice>;

    expect(Array.isArray(after.lines)).toBe(true);
    expect(after.lines).toEqual([{ item: "Paper", qty: 1 }, { item: "Ink", qty: 7 }]);
    expect(after.lines[0]).toBe(before.lines[0]);
    expect(after.lines[1]).not.toBe(before.lines[1]);
    expect(before.lines[1].qty).toBe(2);
  });

  it("resetState restores nested values", () => {
    const store = createDocumentState(invoice());

    store.getState().setState("form.address.city", "Medan");
    store.getState().setState("lines.0.qty", 5);
    store.getState().resetState();

    expect(store.getState().getValue()).toEqual(invoice());
  });

  it("keeps two stores apart that were made from the same object", () => {
    const initial = invoice();
    const first = createDocumentState(initial);
    const second = createDocumentState(initial);

    first.getState().setState("form.customer", "Berkah");

    expect(second.getState().getValue("form.customer")).toBe("Andalan");
  });

  it("puts an object where the path runs through a value that is not one", () => {
    const store = createDocumentState({ total: 5 });

    store.getState().setState("total.net", 4);

    expect(store.getState().getValue()).toEqual({ total: { net: 4 } });
  });

  it("writes through an object that is not plain data without replacing it", () => {
    class Price {
      amount = 1;
      get doubled() {
        return this.amount * 2;
      }
    }
    const price = new Price();
    const store = createDocumentState({ price });

    store.getState().setState("price.amount", 5);

    expect(store.getState().getValue("price")).toBe(price);
    expect(price.doubled).toBe(10);
  });
});

describe("withValueAt", () => {
  it("returns the state with the value and leaves the given one alone", () => {
    const state = { user: { name: "Alice", age: 30 } };

    const next = withValueAt(state, "user.name", "Bob");

    expect(next).toEqual({ user: { name: "Bob", age: 30 } });
    expect(state).toEqual({ user: { name: "Alice", age: 30 } });
  });

  it("makes the objects a new path needs", () => {
    expect(withValueAt({}, "user.address.city", "Bandung")).toEqual({ user: { address: { city: "Bandung" } } });
  });

  it.each(["__proto__.polluted", "user.__proto__.polluted", "constructor.prototype.polluted", "user.constructor.polluted"])(
    "refuses %s",
    (path) => {
      const state = { user: { name: "Alice" } };

      expect(() => withValueAt(state, path, "yes")).toThrow(InvalidStatePathError);

      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(state).toEqual({ user: { name: "Alice" } });
    },
  );
});

describe("prototype keys in a path", () => {
  const objectPrototype = Object.prototype as Record<string, unknown>;
  const inherited = () => ({} as Record<string, unknown>).polluted;

  afterEach(() => {
    delete objectPrototype.polluted;
  });

  it.each([
    "__proto__.polluted",
    "user.__proto__.polluted",
    "constructor.prototype.polluted",
    "user.constructor.polluted",
    "prototype.polluted",
  ])("setByPath refuses %s and writes nothing", (path) => {
    const obj: Record<string, unknown> = { user: { name: "Alice" } };

    expect(() => setByPath(obj, path, "yes")).toThrow(InvalidStatePathError);

    expect(inherited()).toBeUndefined();
    expect(obj).toEqual({ user: { name: "Alice" } });
  });

  it("reports the refusal as INVALID_STATE and names the path", () => {
    let caught: unknown;
    try {
      setByPath({}, "user.__proto__.polluted", "yes");
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(InvalidStatePathError);
    expect(caught).toMatchObject({ code: ERROR_CODES.INVALID_STATE });
    expect((caught as Error).message).toContain('"user.__proto__.polluted"');
  });

  it("setState refuses the path, keeps the state and notifies nobody", () => {
    const store = createDocumentState({ count: 1 });
    const before = store.getState().state;
    let notified = 0;
    store.getState().subscribe(() => {
      notified += 1;
    });

    expect(() => store.getState().setState("__proto__.polluted", "yes")).toThrow(InvalidStatePathError);

    expect(inherited()).toBeUndefined();
    expect(store.getState().state).toBe(before);
    expect(notified).toBe(0);
  });

  it.each(["__proto__", "constructor", "user.__proto__", "user.constructor", "items.constructor", "prototype.x"])(
    "getByPath resolves %s to undefined",
    (path) => {
      const obj = { user: { name: "Alice" }, items: [1], prototype: { x: 1 } };

      expect(getByPath(obj, path)).toBeUndefined();
    },
  );

  it("getByPath does not read a key that a JSON document declared under a prototype name", () => {
    const parsed = JSON.parse('{"__proto__": {"polluted": "yes"}}') as Record<string, unknown>;

    expect(getByPath(parsed, "__proto__.polluted")).toBeUndefined();
  });

  it("getValue cannot hand out the prototype for a later write to go through", () => {
    const store = createDocumentState({});

    expect(store.getState().getValue("__proto__")).toBeUndefined();
  });
});
