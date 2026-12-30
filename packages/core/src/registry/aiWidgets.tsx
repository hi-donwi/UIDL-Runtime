import * as z from "zod";
import type { ComponentRegistry, WidgetManifest } from "../types";
import { createRegistry } from "./registry";
import { ApprovalDiff, ConversationThread, MissionTimeline, SourceCitations } from "../components/ai";
import {
  AiStateSchema, DiffSchema, SourceListSchema, ThreadSchema, TimelineSchema,
  type AiAudience, type AiMode,
} from "../components/ai/schema";
import { isAiEnabled } from "../components/ai/visibility";

export interface AiRegistryOptions {
  /** Both values must come from the host. Never read them from a UIDL document. */
  aiMode?: AiMode;
  audience?: AiAudience;
}

function widget<T extends z.ZodType>(
  type: string,
  data: { name: string; schema: T },
  render: (items: z.infer<T>, state: z.infer<typeof AiStateSchema>) => React.ReactElement,
): WidgetManifest {
  const fallback = { supported: false, fallback: "unavailable" } as const;
  const shape = z.strictObject({ [data.name]: data.schema, state: AiStateSchema.optional() });
  return {
    type, category: "data", acceptsChildren: false, hideFromPalette: true,
    defaultProps: { [data.name]: [] },
    propDescriptors: [
      { name: data.name, type: "array", required: true, bindable: true },
      { name: "state", type: "enum", values: AiStateSchema.options, bindable: true },
    ],
    propSchema: z.toJSONSchema(shape),
    parity: { android: fallback, flutter: fallback, rust: fallback },
    // Extract only declared data. The component validates bound items before rendering.
    component: (props) => {
      const state = AiStateSchema.optional().safeParse(props.state);
      return render(props[data.name] as z.infer<T>, state.success ? state.data ?? "ready" : "error");
    },
  };
}

/** An isolated registry per host surface. No default registration or document-supplied actions. */
export function createAiRegistry({ aiMode, audience = "public" }: AiRegistryOptions = {}): ComponentRegistry {
  const registry = createRegistry();
  if (!isAiEnabled(aiMode, audience)) return registry;
  registry.register(widget("SourceCitations", { name: "sources", schema: SourceListSchema },
    (sources, state) => <SourceCitations sources={sources} audience={audience} state={state} />));
  registry.register(widget("ConversationThread", { name: "messages", schema: ThreadSchema },
    (messages, state) => <ConversationThread messages={messages} audience={audience} aiMode={aiMode} state={state} />));
  if (aiMode !== "mission" || audience !== "internal") return registry;
  registry.register(widget("ApprovalDiff", { name: "entries", schema: DiffSchema },
    (entries, state) => <ApprovalDiff entries={entries} readOnly state={state} />));
  registry.register(widget("MissionTimeline", { name: "steps", schema: TimelineSchema },
    (steps, state) => <MissionTimeline steps={steps} state={state} />));
  return registry;
}
