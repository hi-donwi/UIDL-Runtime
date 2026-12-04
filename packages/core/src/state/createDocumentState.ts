import { create } from "zustand";
import { ERROR_CODES } from "../errors/errors";

export interface DocumentStateStore {
  state: Record<string, unknown>;
  /**
   * Writes `value` at `path`. The state that was there is not changed: the objects and lists
   * along the path are replaced by copies that hold the new value, and every other value stays
   * the object it was.
   */
  setState: (path: string, value: unknown) => void;
  /**
   * The value at `path`, or the whole state without one. What it returns is never changed by a
   * later write. The whole state is the same object until the next write and another object
   * after it: `UIDocumentRenderer` compares it to know whether to render again.
   */
  getValue: (path?: string) => unknown;
  /** Goes back to the state the store was created with. */
  resetState: () => void;
  /**
   * Subscribe to state changes (fires after every setState/resetState). Returns an
   * unsubscribe function. Used by UIDocumentRenderer so documents bound to
   * `state.*` re-render when an action (e.g. a `setState` wired to an overlay's
   * `onClose`) mutates the store — without this, state-bound props like
   * `open: { "$bind": "state.overlays.x" }` would render once and never update.
   */
  subscribe: (listener: () => void) => () => void;
}

export function createDocumentState(initialState?: Record<string, unknown>) {
  const snapshot = initialState ?? {};
  const listeners = new Set<() => void>();

  return create<DocumentStateStore>()((set, get) => ({
    state: { ...snapshot },

    setState: (path, value) => {
      set({ state: withValueAt(get().state, path, value) });
      listeners.forEach((listener) => listener());
    },

    getValue: (path) => {
      if (!path) return get().state;
      return getByPath(get().state, path);
    },

    resetState: () => {
      set({ state: { ...snapshot } });
      listeners.forEach((listener) => listener());
    },

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  }));
}

export type DocumentStateHook = ReturnType<typeof createDocumentState>;

/**
 * A path segment that addresses an object's prototype instead of a value in the model. No path
 * resolves one: a read gets `undefined` and a write is refused. A document is data from outside
 * the host, and `__proto__.x` in a write path would otherwise change every object on the page.
 */
function isPrototypeKey(key: string): boolean {
  return key === "__proto__" || key === "constructor" || key === "prototype";
}

/** The first segment of `path` that names a prototype key, or `undefined` when there is none. */
export function findPrototypeKey(path: string): string | undefined {
  return path.split(".").find(isPrototypeKey);
}

/** Thrown by a write whose path names a prototype key. Carries the spec's `INVALID_STATE` code. */
export class InvalidStatePathError extends Error {
  readonly code = ERROR_CODES.INVALID_STATE;

  constructor(path: string, key: string) {
    super(`State path "${path}" is refused: "${key}" addresses an object's prototype, not a value in the model.`);
    this.name = "InvalidStatePathError";
  }
}

export function getByPath(obj: Record<string, unknown>, path: string): unknown {
  const keys = path.split(".");
  let current: unknown = obj;

  for (const key of keys) {
    if (isPrototypeKey(key)) return undefined;
    if (current && typeof current === "object" && key in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[key];
    } else {
      return undefined;
    }
  }

  return current;
}

/**
 * `state` with `value` at `path`, as a new object. `state` itself is not changed: each object
 * and list along the path is replaced by a copy that holds the new value, and every other value
 * is carried over as the object it was. A reader can therefore tell what a write touched by
 * comparing objects, and a state that was handed out earlier still shows what it showed.
 *
 * Only plain objects and lists are copied, which is all that JSON state holds. Any other object
 * on the path (a class instance that the host put there) cannot be copied without changing what
 * it is, so the write changes it in place.
 */
export function withValueAt(state: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const keys = path.split(".");
  const refused = keys.find(isPrototypeKey);
  if (refused !== undefined) throw new InvalidStatePathError(path, refused);

  return writeAt(state, keys, 0, value);
}

function writeAt(container: unknown, keys: string[], depth: number, value: unknown): Record<string, unknown> {
  const target = writableCopy(container);
  const key = keys[depth];
  target[key] = depth === keys.length - 1 ? value : writeAt(target[key], keys, depth + 1, value);
  return target;
}

/** What a write may put a key into: a copy of plain data, the object itself otherwise, `{}` for anything else. */
function writableCopy(container: unknown): Record<string, unknown> {
  if (Array.isArray(container)) return [...container] as unknown as Record<string, unknown>;
  if (typeof container !== "object" || container === null) return {};

  const prototype: unknown = Object.getPrototypeOf(container);
  if (prototype === Object.prototype || prototype === null) return { ...container };
  return container as Record<string, unknown>;
}

/**
 * Writes `value` at `path` into `obj` itself. The state store does not use it: it writes with
 * `withValueAt`, which leaves the state it was given as it was.
 */
export function setByPath(obj: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split(".");
  // Checked for the whole path before the first write, so a refusal leaves no half-built branch.
  const refused = keys.find(isPrototypeKey);
  if (refused !== undefined) throw new InvalidStatePathError(path, refused);

  const lastKey = keys.pop()!;
  let current = obj;

  for (const key of keys) {
    if (!(key in current) || typeof current[key] !== "object" || current[key] === null) {
      current[key] = {};
    }
    current = current[key] as Record<string, unknown>;
  }

  current[lastKey] = value;
}
