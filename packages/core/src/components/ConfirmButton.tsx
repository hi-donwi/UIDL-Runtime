import { useState, type MouseEvent } from "react";
import { useRuntimeMessages } from "../i18n/runtimeMessagesContext";
import { Button as PlainButton, type ButtonProps as PlainButtonProps } from "./Button";
import { Dialog } from "./Dialog";

export interface ButtonConfirm {
  /** The question, as the dialog's title. */
  title: string;
  /** What happens if the reader goes on. */
  content?: string;
  /** Defaults to the button's own label. */
  confirmLabel?: string;
  /** Defaults to the runtime `cancel` message. */
  cancelLabel?: string;
}

export interface ButtonProps extends PlainButtonProps {
  /** Asks in a dialog first; `onClick` runs only when the reader confirms. */
  confirm?: ButtonConfirm;
}

function ConfirmedButton({ confirm, onClick, ...props }: ButtonProps & { confirm: ButtonConfirm }) {
  const messages = useRuntimeMessages();
  const [asking, setAsking] = useState(false);
  const close = () => setAsking(false);
  const go = (event: MouseEvent<HTMLButtonElement>) => {
    close();
    onClick?.(event);
  };
  const footer = (
    <>
      <PlainButton label={confirm.cancelLabel ?? messages.cancel} onClick={close} />
      <PlainButton
        label={confirm.confirmLabel ?? props.label}
        variant={props.variant === "danger" ? "danger" : "primary"}
        onClick={go}
      />
    </>
  );
  return (
    <>
      <PlainButton {...props} aria-haspopup="dialog" onClick={() => setAsking(true)} />
      <Dialog open={asking} title={confirm.title} content={confirm.content} footer={footer} onClose={close} />
    </>
  );
}

/** Button, which asks before it acts when `confirm` says so. */
export function Button({ confirm, ...props }: ButtonProps) {
  return confirm?.title ? <ConfirmedButton confirm={confirm} {...props} /> : <PlainButton {...props} />;
}
