import { actionList, isResolvable, type Argument, type Arguments } from "../renderer/componentParams";
import { findPrototypeKey } from "../state/createDocumentState";
import { hasOwn } from "../utils/hasOwn";
import type { ComponentParamType } from "../types";

/**
 * What a component may declare and what an instance may give it (ADR-0029), for the validator.
 * Nothing here reads the rest of the document.
 */

/** A name that `param.<name>` can read. */
const PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** What a parameter of each type holds: how a message says it, and a value to check an action with. */
const PARAM_TYPES: Record<ComponentParamType, { holds: string; accepts: (value: unknown) => boolean; sample: unknown }> = {
  string: { holds: "a string", accepts: (value) => typeof value === "string", sample: "param" },
  number: { holds: "a number", accepts: (value) => typeof value === "number", sample: 1 },
  boolean: { holds: "true or false", accepts: (value) => typeof value === "boolean", sample: true },
  array: { holds: "a list", accepts: (value) => Array.isArray(value), sample: [] },
  object: { holds: "an object", accepts: isRecord, sample: {} },
  action: { holds: "an action or a list of actions", accepts: (value) => Array.isArray(value) || isRecord(value), sample: [] },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The parameters of a component that are declared as the rules ask, by their name. */
export type DeclaredParams = ReadonlyMap<string, DeclaredParam>;

export interface DeclaredParam {
  type: ComponentParamType;
  enum?: readonly string[];
  required: boolean;
  hasDefault: boolean;
}

/** Something wrong with a declaration or an argument, and where, below the value that was checked. */
export interface ComponentProblem {
  at: string;
  message: string;
}

/** The parameters that `params` declares, and what is wrong with the others. */
export function readParams(params: unknown): { declared: DeclaredParams; problems: ComponentProblem[] } {
  const declared = new Map<string, DeclaredParam>();
  const problems: ComponentProblem[] = [];
  if (params === undefined) return { declared, problems };
  if (!isRecord(params)) return { declared, problems: [{ at: "", message: "The parameters of a component must be an object" }] };

  for (const [name, param] of Object.entries(params)) {
    const report = (at: string, message: string) => problems.push({ at: `.${name}${at}`, message: `Parameter "${name}" ${message}` });

    if (!PARAM_NAME.test(name) || findPrototypeKey(name) !== undefined) {
      report("", "needs a name of letters, digits, - and _ that starts with a letter or _");
      continue;
    }
    const type = isRecord(param) ? param.type : undefined;
    if (!isRecord(param) || typeof type !== "string" || !hasOwn(PARAM_TYPES, type)) {
      report("", `must have one of the types ${Object.keys(PARAM_TYPES).join(", ")}`);
      continue;
    }

    const choices = param.enum;
    const isEnum = Array.isArray(choices) && choices.length > 0 && choices.every((choice) => typeof choice === "string");
    if (choices !== undefined && (type !== "string" || !isEnum)) report(".enum", 'can have an "enum" only as a list of strings, and only with the type string');

    const one: DeclaredParam = {
      type: type as ComponentParamType,
      ...(isEnum && { enum: choices as string[] }),
      required: param.required === true,
      hasDefault: param.default !== undefined && param.default !== null,
    };
    declared.set(name, one);

    if (!one.hasDefault) continue;
    if (one.required) report(".default", "is required, so its default is never taken");
    if (isResolvable(param.default)) {
      report(".default", "has a $bind or an $expr as its default. A default is taken as it is written");
      continue;
    }
    const mismatch = argumentMismatch(one, param.default);
    if (mismatch !== undefined) report(".default", `${mismatch}, and its default does not`);
  }
  return { declared, problems };
}

/** What a parameter asks of a written value that does not have it, or `undefined`. */
export function argumentMismatch(param: DeclaredParam, value: unknown): string | undefined {
  const { holds, accepts } = PARAM_TYPES[param.type];
  if (!accepts(value)) return `must hold ${holds}`;
  if (param.enum && !param.enum.includes(value as string)) return `must hold one of ${param.enum.join(", ")}`;
  return undefined;
}

/** The choices that a variant of this parameter can have, or `undefined` when it can have no variant. */
export function variantChoices(param: DeclaredParam): readonly string[] | undefined {
  return param.type === "boolean" ? ["true", "false"] : param.enum;
}

/**
 * An argument of the declared type for every parameter. An action inside a component is checked
 * with these in place, because the document holds the real ones only where an instance is.
 */
export function sampleArguments(params: DeclaredParams): Arguments {
  return new Map(
    [...params].map(([name, param]): [string, Argument] => {
      const { sample } = PARAM_TYPES[param.type];
      if (param.type === "action") return [name, { kind: "actions", actions: actionList(sample) }];
      return [name, { kind: "written", value: param.enum?.[0] ?? sample }];
    }),
  );
}
