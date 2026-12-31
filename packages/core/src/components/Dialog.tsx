import { useRef, type HTMLAttributes, type ReactNode } from "react";
import { useRuntimeMessages } from "../i18n/runtimeMessagesContext";
import { cn } from "../utils/cn";
import { Button } from "./Button";
import { overlayMotionClasses, useOverlayBehavior, useOverlayPresence } from "./overlayBehavior";

export interface DialogProps extends Omit<HTMLAttributes<HTMLDivElement>, "content"> {
  title?: string;
  content?: ReactNode;
  open?: boolean;
  onClose?: () => void;
  /** Text of the footer close button. Defaults to the runtime `close` message. */
  closeLabel?: string;
  /** Replaces the footer's close button, for a dialog that asks for a choice. */
  footer?: ReactNode;
}

export function Dialog({ title, content, open, onClose, closeLabel, footer, ...props }: DialogProps) {
  const messages = useRuntimeMessages();
  // Same presence/motion story as Drawer/Panel: fade in on show, fade out on close. Snackbar
  // stays instant on purpose — it's a transient, timer-managed notification where an exit
  // transition would fight the auto-dismiss timing.
  const { mounted, closing, entered } = useOverlayPresence(open);
  const containerRef = useRef<HTMLDivElement>(null);
  useOverlayBehavior(open && mounted, onClose, containerRef);

  if (!mounted) return null;

  const motion = overlayMotionClasses(closing);
  const fade = !closing && entered ? "opacity-100" : "opacity-0";

  return (
    /*
     * Modal: the `.backdrop` utility (10% black + a 2px
     * blur, not a 50% scrim), and a bordered `rounded-lg shadow-2xl` surface at `w-dialog`
     * (24rem). The title bar follows FormHeader. On a phone it keeps a margin on every side, and a
     * long message scrolls between the title and the buttons, so the choice stays on screen.
     */
    <div className={cn("backdrop meridian-overlay z-50 flex items-center justify-center p-4", motion.fade, fade)}>
      <div data-overlay-backdrop="" className="absolute inset-0" onClick={onClose} />
      <div
        ref={containerRef}
        tabIndex={-1}
        {...props}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "uidl-dialog w-dialog max-w-full max-h-full relative z-10 flex flex-col overflow-hidden outline-none rounded-lg border border-gray-200 bg-white shadow-2xl dark:border-gray-800 dark:bg-gray-850",
          props.className,
        )}
      >
        {title && (
          <h3 className="min-h-row-large flex flex-shrink-0 items-center border-b border-gray-200 px-4 text-xl font-semibold dark:border-gray-800 dark:text-gray-25">
            {title}
          </h3>
        )}
        {content && <div className="min-h-0 overflow-y-auto px-4 py-4 text-base text-gray-900 dark:text-gray-200">{content}</div>}
        <div className="flex flex-shrink-0 flex-wrap justify-end gap-2 border-t border-gray-200 px-4 py-3 dark:border-gray-800">
          {footer ?? <Button onClick={onClose}>{closeLabel || messages.close}</Button>}
        </div>
      </div>
    </div>
  );
}
