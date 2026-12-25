import { ERROR_CODES } from "../errors/errors";

/**
 * How many JSON values the actions that components are given may be copied to in one pass. A
 * component can hand on twice the actions it was given, so what a small document describes doubles
 * with each component inside another. The runtimes of `runtime-*` have the same limits.
 */
const MAX_COPIED_VALUES = 1_000_000;

/** How deep the JSON of an action that a component is given may be nested. */
const MAX_COPIED_DEPTH = 512;

/** Raised for a document whose components are given more actions than a pass may copy. */
export class CopiedActionsLimitError extends Error {
  readonly code = ERROR_CODES.RENDER;

  constructor(problem: string) {
    super(`[uidl-runtime] The actions that components are given ${problem}`);
    this.name = "CopiedActionsLimitError";
  }
}

/** What the actions of one pass may still be copied to. */
export class CopyBudget {
  private left = MAX_COPIED_VALUES;

  /** A pass starts here. The instances it does not make again cost it nothing. */
  begin(): void {
    this.left = MAX_COPIED_VALUES;
  }

  take(size: number): void {
    this.left -= size;
    if (this.left < 0) throw new CopiedActionsLimitError(`are more than ${MAX_COPIED_VALUES} values`);
  }

  /**
   * Takes the JSON values that `actions` are, and gives how many they are. An action that stands
   * in several places counts in each of them, although they share one object.
   */
  weigh(actions: readonly unknown[]): number {
    const before = this.left;
    for (const action of actions) this.weighValue(action, 1);
    return before - this.left;
  }

  private weighValue(value: unknown, depth: number): void {
    this.take(1);
    if (depth > MAX_COPIED_DEPTH) throw new CopiedActionsLimitError(`are nested deeper than ${MAX_COPIED_DEPTH} levels`);
    if (typeof value !== "object" || value === null) return;
    for (const inside of Object.values(value)) this.weighValue(inside, depth + 1);
  }
}
