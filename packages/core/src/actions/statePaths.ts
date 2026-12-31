import { findPrototypeKey } from "../state/createDocumentState";
import { hasOwn } from "../utils/hasOwn";

/**
 * The fields through which an action names a state path that it writes, by the kind of the
 * action (ADR-0013).
 */
const STATE_PATH_FIELDS = {
  setState: ["path"],
  mutate: ["statusPath", "errorPath", "fieldErrorsPath", "resultPath"],
  command: ["statusPath", "errorPath", "fieldErrorsPath", "resultPath"],
  download: ["statusPath", "errorPath", "resultPath"],
  api: ["dataSource"],
} as const;

/** A kind of action that writes state at a path the document names. */
export type StateWritingActionKind = keyof typeof STATE_PATH_FIELDS;

/** True when `kind`, a key of a document, is a kind of action that names a state path to write. */
export function isStateWritingActionKind(kind: string): kind is StateWritingActionKind {
  return hasOwn(STATE_PATH_FIELDS, kind);
}

/** A state path that an action names and that a document may not write. */
export interface RefusedStatePath {
  /** The field of the action that holds the path, e.g. `statusPath`. */
  field: string;
  /** Why the path is refused, as a sentence that starts with the action and the field. */
  reason: string;
}

/**
 * The path below the state that a state path of an action names. It may start with its scope, as
 * a binding does: `state.form.status` and `form.status` are one place (ADR-0028).
 */
export function withoutStateScope(path: string): string {
  return path.startsWith("state.") ? path.slice("state.".length) : path;
}

/** True when a state path written by a document names the reserved query envelope. */
export function isReservedDataEnvelopePath(path: string): boolean {
  const inState = withoutStateScope(path);
  return inState === "$data" || inState.startsWith("$data.");
}

/**
 * The state paths of an action that a document may not write: a path into the runtime-owned
 * `$data` envelope, a path through an object's prototype, or a value that is not a path at all.
 * `config` is what the action holds under its kind, e.g. the object under `mutate`.
 *
 * The interpreter refuses the action for the first of them and the semantic validator reports
 * all of them, so a document is told when it is validated what it would be refused for when it
 * runs. The fields are read the way the interpreter reads them when it writes.
 */
export function findRefusedStatePaths(kind: StateWritingActionKind, config: object): RefusedStatePath[] {
  const refused: RefusedStatePath[] = [];
  for (const field of STATE_PATH_FIELDS[kind]) {
    const path: unknown = (config as Record<string, unknown>)[field];
    if (isLeftOut(kind, path)) continue;

    const reason = refusalOf(`${kind}.${field}`, path);
    if (reason !== undefined) refused.push({ field, reason });
  }
  return refused;
}

/** `setState` cannot do without its path. Any other path may be left out or empty, and is then not written. */
function isLeftOut(kind: StateWritingActionKind, path: unknown): boolean {
  return kind !== "setState" && (path === undefined || path === null || path === "");
}

/** Why a document may not write `path`, or `undefined` when it may. `field` names the path in the sentence. */
function refusalOf(field: string, path: unknown): string | undefined {
  if (typeof path !== "string" || withoutStateScope(path).length === 0) {
    return `${field} must be a non-empty state path.`;
  }
  if (isReservedDataEnvelopePath(path)) {
    return `${field} "${path}" targets the reserved $data envelope. Documents may read state.$data.* but must not write it.`;
  }
  const prototypeKey = findPrototypeKey(path);
  if (prototypeKey !== undefined) {
    return `${field} "${path}" names "${prototypeKey}", which addresses an object's prototype, not a value in the model.`;
  }
  return undefined;
}
