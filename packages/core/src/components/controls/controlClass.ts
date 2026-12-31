import { cn } from "../../utils/cn";

/** The hooks every text-like control carries; the document's own classes come last. */
export function controlClass(size: "small" | "large", border: boolean, own?: string): string {
  return cn("uidl-control", size === "small" && "uidl-control-sm", border ? undefined : "uidl-control-flush", own);
}
