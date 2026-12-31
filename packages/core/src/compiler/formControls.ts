/* The control of each field of a generated form. */
import type { UIDLNode } from "../types";
import type { Language } from "../utils/i18n";
import { findRuntimeMessageCatalog, formatMessage, runtimeMessagesEn } from "../i18n/runtimeMessages";
import { semanticNodeId, type FieldMeta, type FormPageMeta } from "./types.js";

interface ControlContext {
  field: FieldMeta;
  lang: Language;
  meta: FormPageMeta;
  id: string;
  /** Props every control of this field takes. */
  base: Record<string, unknown>;
}

type Messages = typeof runtimeMessagesEn;

const messagesOf = (lang: Language): Messages => findRuntimeMessageCatalog(lang) ?? runtimeMessagesEn;

const bound = (key: string) => ({ $bind: `state.${key}` });

const writes = (key: string) => ({ onChange: [{ setState: { path: key, value: null } }] });

function control({ field, id }: ControlContext, type: string, props: Record<string, unknown>): UIDLNode {
  return { id, type, props, events: writes(field.key) };
}

function placeholderOf(field: FieldMeta, lang: Language): string | undefined {
  return typeof field.placeholder === "string" ? field.placeholder : field.placeholder?.[lang];
}

/** A boxed, compact control. A required or explained field says so under or beside the control. */
function baseProps(field: FieldMeta, lang: Language): Record<string, unknown> {
  const help = field.help?.[lang] ?? field.help?.en;
  const described = field.widget === "Slider" || field.widget === "Switch" ? {} : {
    ...(field.required ? { required: true } : {}),
    ...(help ? { help } : {}),
  };
  // A checkbox and a switch have no density in their manifests, and a host that checks props
  // before it renders rejects the whole document over an unknown one.
  const sized = field.widget === "Checkbox" || field.widget === "Switch"
    ? {}
    : { size: "small", error: { $bind: `state.formErrors.${field.key}` } };
  return { ...sized, ...described, ...(field.readOnly ? { disabled: true } : {}) };
}

export function linkDoctypeOf(field: FieldMeta): string | undefined {
  const target = field.options && typeof field.options === "object" && "doctype" in field.options ? field.options : undefined;
  return (target as { doctype: string } | undefined)?.doctype ?? (field as { linkDoctype?: string }).linkDoctype;
}

function staticOptions(field: FieldMeta, meta: FormPageMeta): Array<{ value: string; label: string }> {
  if (Array.isArray(field.options)) return field.options;
  if (meta.states && field.key === meta.states.field) return meta.states.values.map((value) => ({ value, label: value }));
  return [];
}

function selectPlaceholder({ field, lang }: ControlContext): string {
  return placeholderOf(field, lang) ?? formatMessage(messagesOf(lang).selectPlaceholder, { label: field.label[lang] ?? field.key });
}

interface LookupNote {
  suffix: string;
  value: string;
  color: string;
  condition: Record<string, unknown>;
}

function lookupNotes(context: ControlContext, dsKey: string): UIDLNode[] {
  const messages = messagesOf(context.lang);
  const status = (value: string) => ({ "==": [{ path: `state.$data.${dsKey}.status` }, { literal: value }] });
  const muted = "{primitives.color.text-secondary}";
  const notes: LookupNote[] = [
    { suffix: "loading", value: messages.loading, color: muted, condition: status("loading") },
    { suffix: "error", value: messages.optionsLoadFailed, color: "{primitives.color.error}", condition: status("error") },
    {
      suffix: "empty",
      value: messages.optionsEmpty,
      color: muted,
      condition: { and: [status("success"), { "==": [{ path: `state.$data.${dsKey}.rows.length` }, { literal: 0 }] }] },
    },
  ];
  return notes.map((note) => ({
    id: `${context.id}-${note.suffix}`,
    type: "Text",
    props: { value: note.value },
    style: { fontSize: "text-xs", color: note.color },
    visibility: { condition: note.condition },
  }));
}

/**
 * A scoped lookup: a Select filled from a `$query` of the target doctype (the data source is
 * declared by the page), with a note for each state of that query.
 */
function lookupControl(context: ControlContext): UIDLNode {
  const { field, id, base } = context;
  const dsKey = `link_${field.key}`;
  const target = (field.options ?? {}) as { valueKey?: string; labelKey?: string };
  const select = control({ ...context, id: `${id}-select` }, "Select", {
    ...base,
    value: bound(field.key),
    options: { $bind: `state.$data.${dsKey}.rows` },
    // Lookup rows are the target's own records, so the Select is told which keys to read.
    optionValueKey: target.valueKey ?? "id",
    optionLabelKey: target.labelKey ?? "name",
    placeholder: selectPlaceholder(context),
  });
  return {
    id,
    type: "Column",
    style: { display: "flex", flexDirection: "column", gap: "gap-1" },
    children: [select, ...lookupNotes(context, dsKey)],
  };
}

/** What the field's meta says about its input; a textarea has none of it. */
function inputProps(field: FieldMeta): Record<string, unknown> {
  return {
    ...(field.inputType ? { valueType: field.inputType } : {}),
    ...(field.inputMode ? { inputMode: field.inputMode } : {}),
    ...(field.width === "short" ? { className: "uidl-input-short" } : {}),
    ...(field.width === "full" ? { className: undefined } : {}),
  };
}

function textControl(context: ControlContext, type: "TextField" | "Textarea", extra: Record<string, unknown> = {}): UIDLNode {
  const { field, lang, base } = context;
  const props = { ...base, value: bound(field.key), placeholder: placeholderOf(field, lang) ?? "", ...extra };
  return control(context, type, type === "TextField" ? { ...props, ...inputProps(field) } : props);
}

const optionControl = (context: ControlContext) =>
  control(context, context.field.widget, {
    ...context.base,
    value: bound(context.field.key),
    options: staticOptions(context.field, context.meta),
  });

const toggleControl = (context: ControlContext) =>
  control(context, context.field.widget, { ...context.base, checked: bound(context.field.key) });

const BUILDERS: Partial<Record<FieldMeta["widget"], (context: ControlContext) => UIDLNode>> = {
  Checkbox: toggleControl,
  Switch: toggleControl,
  Select: optionControl,
  RadioGroup: optionControl,
  Link: (context) =>
    linkDoctypeOf(context.field)
      ? lookupControl(context)
      : control(context, "Select", {
          ...context.base,
          value: bound(context.field.key),
          options: Array.isArray(context.field.options) ? context.field.options : [],
          placeholder: selectPlaceholder(context),
        }),
  Textarea: (context) => textControl(context, "Textarea"),
  Currency: (context) =>
    textControl(context, "TextField", {
      placeholder: placeholderOf(context.field, context.lang) || "0",
      inputMode: "decimal",
      className: "uidl-input-short",
    }),
  Date: (context) =>
    textControl(context, "TextField", {
      placeholder: placeholderOf(context.field, context.lang) || "YYYY-MM-DD",
      valueType: "date",
      className: "uidl-input-short",
    }),
  Slider: (context) => control(context, "Slider", { ...context.base, value: bound(context.field.key) }),
};

export function buildFormControlNode(field: FieldMeta, lang: Language, meta: FormPageMeta): UIDLNode {
  const context: ControlContext = { field, lang, meta, id: semanticNodeId("form", meta.name, field.key), base: baseProps(field, lang) };
  return (BUILDERS[field.widget] ?? ((other: ControlContext) => textControl(other, "TextField")))(context);
}
