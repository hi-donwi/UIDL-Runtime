import type { UIDLDocument, UIDLNode } from "../types";
import { compileFormPage, type CompileFormOptions } from "./form.js";
import { compileSettingsPage, type CompileSettingsOptions } from "./settings.js";
import { assertHostCommandAllowed, resolveLocalizedText } from "./hostAction.js";
import type { FormPageMeta, LocalizedText, SettingsPageMeta } from "./types.js";

export interface CommandFormInput {
  meta: FormPageMeta;
  commandName: string;
  submitLabel: LocalizedText;
  options: CompileFormOptions;
}

export interface CommandSettingsInput {
  meta: SettingsPageMeta;
  commandName: string;
  submitLabel: LocalizedText;
  options: CompileSettingsOptions;
}

export function compileCommandFormPage(input: CommandFormInput): UIDLDocument {
  if (input.meta.states) {
    throw new Error("[invalid_preset_contract] command-backed forms cannot define state transitions");
  }
  assertHostCommandAllowed({
    commandName: input.commandName,
    hostCapabilities: input.options.hostCapabilities,
    source: "form submit command",
  });
  const document = compileFormPage(input.meta, "new", input.options);
  return replaceGeneratedSaveCommand({
    document,
    buttonId: "save-btn",
    commandName: input.commandName,
    submitLabel: input.submitLabel,
    lang: input.options.uiPolicy?.lang ?? "id",
  });
}

export function compileCommandSettingsPage(input: CommandSettingsInput): UIDLDocument {
  assertHostCommandAllowed({
    commandName: input.commandName,
    hostCapabilities: input.options.hostCapabilities,
    source: "settings save command",
  });
  const document = compileSettingsPage(input.meta, input.options);
  return replaceGeneratedSaveCommand({
    document,
    buttonId: "settings-save-btn",
    commandName: input.commandName,
    submitLabel: input.submitLabel,
    lang: input.options.uiPolicy?.lang ?? "id",
  });
}

interface ReplaceSaveCommandInput {
  document: UIDLDocument;
  buttonId: string;
  commandName: string;
  submitLabel: LocalizedText;
  lang: "id" | "en";
}

function replaceGeneratedSaveCommand(input: ReplaceSaveCommandInput): UIDLDocument {
  const found = replaceSaveButton(input.document.root, input);
  if (!found) throw new Error(`[invalid_preset_contract] generated ${input.buttonId} was not found`);
  return input.document;
}

function replaceSaveButton(node: UIDLNode, input: ReplaceSaveCommandInput): boolean {
  if (node.id === input.buttonId) {
    const source = firstActionConfig(node);
    if (!source) throw new Error(`[invalid_preset_contract] ${input.buttonId} has no action payload`);
    node.props = { ...node.props, label: resolveLocalizedText(input.submitLabel, input.lang) };
    node.events = {
      ...node.events,
      onClick: [{ command: commandFrom(source, input.commandName) }],
    };
    return true;
  }
  for (const child of node.children ?? []) if (replaceSaveButton(child, input)) return true;
  for (const children of Object.values(node.slots ?? {})) {
    for (const child of children) if (replaceSaveButton(child, input)) return true;
  }
  return false;
}

function firstActionConfig(node: UIDLNode): Record<string, unknown> | null {
  const events = node.events?.onClick;
  const first = Array.isArray(events) ? events[0] : events;
  if (!isRecord(first)) return null;
  const config = isRecord(first.mutate) ? first.mutate : first.command;
  return isRecord(config) ? config : null;
}

function commandFrom(source: Record<string, unknown>, commandName: string): Record<string, unknown> {
  const command: Record<string, unknown> = { name: commandName };
  for (const key of ["payload", "statusPath", "resultPath", "errorPath", "fieldErrorsPath", "onSuccess", "onError"]) {
    if (source[key] !== undefined) command[key] = source[key];
  }
  return command;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
