import type { UIDLNode } from "../types";
import type { Language } from "../utils/i18n";
import type { HostCapabilities, LocalizedText } from "./types.js";
import { isSafeRoutePath, normalizeRoutePath } from "../schema/siteManifestConstants.js";

export interface HostCommandButtonInput {
  id: string;
  label: LocalizedText;
  lang: Language;
  command: string;
  hostCapabilities: HostCapabilities;
}

export function assertHostCommandAllowed(input: {
  commandName: string;
  hostCapabilities: HostCapabilities;
  source: string;
}): void {
  if (!input.commandName.trim() || !input.hostCapabilities.commands.includes(input.commandName)) {
    throw new Error(`[unregistered_command] ${input.source} is not in hostCapabilities.commands`);
  }
}

export function compileHostCommandButton(input: HostCommandButtonInput): UIDLNode {
  if (!/^[A-Za-z][A-Za-z0-9-]{0,63}$/.test(input.id)) {
    throw new Error("[invalid_action_id] host command button id must be a safe UIDL identifier");
  }
  assertHostCommandAllowed({
    commandName: input.command,
    hostCapabilities: input.hostCapabilities,
    source: input.id,
  });
  return {
    id: input.id,
    type: "Button",
    props: { label: resolveLocalizedText(input.label, input.lang) },
    events: { onClick: [{ command: { name: input.command } }] },
  };
}

export function resolveLocalizedText(text: LocalizedText, lang: Language): string {
  return text[lang] ?? text.en ?? text.id;
}

export function resolvePresetRoute(route: string | undefined, fallback: string, source: string): string {
  const candidate = route ?? fallback;
  if (!isSafeRoutePath(candidate)) throw new Error(`[unsafe_route_path] ${source} must be a safe site-relative route`);
  const normalized = normalizeRoutePath(candidate);
  if (!isSafeRoutePath(normalized)) throw new Error(`[unsafe_route_path] ${source} must be a safe site-relative route`);
  return normalized;
}

export function assertUniquePresetRoutes(routes: readonly string[]): void {
  if (new Set(routes).size !== routes.length) throw new Error("[duplicate_route] preset routes must be unique");
}
