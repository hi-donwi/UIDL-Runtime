import type { ApiAllowlist } from "../actions/interpreter";
import type { CommandHandler, DownloadHandler, MutationHandler } from "../types/actions";
import {
  isCommandAllowed,
  type EditorCapabilities,
  type EditorEffectBlockedEvent,
  type EditorEffectKind,
} from "./contract";

export interface PreviewEffectGuardOptions {
  mutationHandler?: MutationHandler;
  commandHandler?: CommandHandler;
  downloadHandler?: DownloadHandler;
  apiAllowlist?: ApiAllowlist;
  onRouteChange?: (route: string | Record<string, unknown>) => void;
  capabilities?: EditorCapabilities;
  effectsDisabled?: boolean;
  onEffectBlocked?: (event: EditorEffectBlockedEvent) => void;
}

export interface GuardedPreviewEffects {
  mutationHandler?: MutationHandler;
  commandHandler?: CommandHandler;
  downloadHandler?: DownloadHandler;
  apiAllowlist?: ApiAllowlist;
  onRouteChange?: (route: string | Record<string, unknown>) => void;
}

const PREVIEW_EFFECTS_DISABLED_REASON = "Effects are disabled in authoring preview mode.";

export function blockEditorEffect(options: {
  effect: EditorEffectKind;
  reason?: string;
  detail?: string;
  payload?: unknown;
  onEffectBlocked?: (event: EditorEffectBlockedEvent) => void;
}): void {
  options.onEffectBlocked?.({
    effect: options.effect,
    reason: options.reason ?? PREVIEW_EFFECTS_DISABLED_REASON,
    detail: options.detail,
    payload: options.payload,
  });
}

function createDisabledAsyncHandler<TRequest, TResponse>(
  effect: EditorEffectKind,
  onEffectBlocked?: (event: EditorEffectBlockedEvent) => void,
): (request: TRequest) => Promise<TResponse> {
  return async (request) => {
    blockEditorEffect({ effect, payload: request, onEffectBlocked });
    throw new Error(PREVIEW_EFFECTS_DISABLED_REASON);
  };
}

function buildGuardedCommandHandler(
  options: PreviewEffectGuardOptions,
): CommandHandler | undefined {
  const { commandHandler, capabilities, effectsDisabled, onEffectBlocked } = options;
  if (effectsDisabled) {
    return createDisabledAsyncHandler("command", onEffectBlocked);
  }
  if (!commandHandler || !capabilities?.commands) {
    return commandHandler;
  }
  return async (request) => {
    if (!isCommandAllowed(request.name, capabilities)) {
      const reason = `Command "${request.name}" is not permitted by editor capabilities.`;
      blockEditorEffect({
        effect: "command",
        reason,
        detail: request.name,
        payload: request,
        onEffectBlocked,
      });
      throw new Error(reason);
    }
    return commandHandler(request);
  };
}

/**
 * Wraps preview action handlers so `effectsDisabled` blocks all outbound side
 * effects and `capabilities.commands` enforces command allowlisting fail-closed.
 */
export function buildGuardedPreviewEffects(
  options: PreviewEffectGuardOptions,
): GuardedPreviewEffects {
  const { mutationHandler, downloadHandler, apiAllowlist, onRouteChange, effectsDisabled, onEffectBlocked } = options;
  if (!effectsDisabled) {
    return {
      mutationHandler,
      commandHandler: buildGuardedCommandHandler(options),
      downloadHandler,
      apiAllowlist,
      onRouteChange,
    };
  }
  return {
    mutationHandler: createDisabledAsyncHandler("mutate", onEffectBlocked),
    commandHandler: createDisabledAsyncHandler("command", onEffectBlocked),
    downloadHandler: createDisabledAsyncHandler("download", onEffectBlocked),
    apiAllowlist: (url: URL) => {
      blockEditorEffect({
        effect: "api",
        detail: url.href,
        payload: { url: url.href },
        onEffectBlocked,
      });
      return false;
    },
    onRouteChange: (route) => {
      blockEditorEffect({ effect: "navigate", payload: route, onEffectBlocked });
    },
  };
}
