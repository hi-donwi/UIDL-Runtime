/* The buttons of a record's state transitions, with a confirmation where one is asked for. */
import type { UIDLNode } from "../types";
import type { Language } from "../utils/i18n";
import { isOneOf } from "./conditions.js";
import type { FormPageMeta, StateTransition } from "./types.js";

interface TransitionContext {
  meta: FormPageMeta;
  transition: StateTransition;
  lang: Language;
}

function mutateAction({ meta, transition }: TransitionContext) {
  const states = meta.states!;
  return {
    mutate: {
      operation: "transition",
      collection: meta.name,
      id: { $expr: { path: "state.id" } },
      transition: transition.name,
      version: { $expr: { path: "state._meta.version" } },
      statusPath: "formStatus",
      resultPath: "savedRecord",
      errorPath: "formError",
      fieldErrorsPath: "formErrors",
      onSuccess: {
        sequence: [
          { setState: { path: states.field, value: { $bind: `event.record.${states.field}` } } },
          { setState: { path: "_meta.version", value: { $bind: "event.meta.version" } } },
        ],
      },
    },
  };
}

const variantOf = (transition: StateTransition) =>
  transition.danger ? "danger" : transition.name === "submit" ? "primary" : "secondary";

function transitionNode(context: TransitionContext): UIDLNode {
  const { meta, transition, lang } = context;
  const label = transition.label[lang] ?? transition.name;
  const question = transition.confirm?.[lang] ?? transition.confirm?.en;
  return {
    id: `transition-${transition.name}`,
    type: "Button",
    props: {
      label,
      variant: variantOf(transition),
      ...(question ? { confirm: { title: label, content: question } } : {}),
    },
    events: { onClick: [mutateAction(context)] },
    visibility: { condition: isOneOf(`state.${meta.states!.field}`, transition.from) },
  };
}

/** Destructive transitions come first, so that they sit apart from the primary action at the end. */
export function transitionNodes(meta: FormPageMeta, lang: Language): UIDLNode[] {
  const ordered = [...meta.states!.transitions].sort((a, b) => Number(Boolean(b.danger)) - Number(Boolean(a.danger)));
  return ordered.map((transition) => transitionNode({ meta, transition, lang }));
}
