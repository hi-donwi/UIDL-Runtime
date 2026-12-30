import type { AiMessages } from "./messages";
import type { AiState } from "./schema";

export function SurfaceStatus({ state, text }: { state?: AiState; text: AiMessages }) {
  return state === "loading" ? (
    <p role="status" className="text-sm text-gray-700 dark:text-gray-300">{text.loading}</p>
  ) : (
    <p role="alert" className="text-sm text-red-700 dark:text-red-400">{text.loadError}</p>
  );
}
