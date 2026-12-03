import { create } from "zustand";
import { ERROR_CODES } from "../errors/errors";

export interface DocumentStateStore {
  state: Record<string, unknown>;
  setState: (path: string, value: unknown) => void;
  /**
   * The value at `path`, or the whole state without one. The whole state is the same object
   * until the next write and another object after it: `UIDocumentRenderer` compares it to
   * know whether to render again.
   */
  getValue: (path?: string) => unknown;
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
      const current = get().state;
      const next = { ...current };
      setByPath(next, path, value);
      set({ state: next });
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
