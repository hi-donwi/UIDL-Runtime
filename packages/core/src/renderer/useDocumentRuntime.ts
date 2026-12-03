import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { createEventBus } from "../actions/eventBus";
import { ActionInterpreter, type ActionHostContext } from "../actions/interpreter";
import type { DocumentStateStore } from "../state/createDocumentState";

export interface DialogRequest {
  title: string;
  content: string;
}

export interface SnackbarRequest {
  message: string;
  duration?: number;
}

/** What a mounted document does with the feedback its actions ask for. */
export interface DocumentFeedback {
  showDialog: (dialog: DialogRequest) => void;
  showSnackbar: (snackbar: SnackbarRequest) => void;
  onRouteChange?: (route: string | Record<string, unknown>) => void;
}

// React 18 warns about a layout effect during server rendering, where no effect runs at all.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const noSubscription = () => undefined;

/**
 * The whole state of `stateStore`, read again whenever the store reports a write. `undefined`
 * without a store.
 *
 * React compares what the store holds when the subscription starts with what was rendered, so
 * a write that lands while the document is still mounting is rendered as well.
 */
export function useStoreState(stateStore: DocumentStateStore | undefined): Record<string, unknown> | undefined {
  const subscribe = useCallback(
    (onChange: () => void) => (stateStore ? stateStore.subscribe(onChange) : noSubscription),
    [stateStore],
  );
  const getSnapshot = useCallback(() => stateStore?.getValue() as Record<string, unknown> | undefined, [stateStore]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * The event bus of a mounted document, and the delivery of what its actions ask the host for:
 * a dialog, a snackbar, a route change.
 *
 * The listeners are attached when the bus is made, not in an effect, so nothing an action
 * emits while the document is still mounting is lost. They deliver to the latest feedback, and
 * to none once the document is unmounted.
 */
class DocumentEvents {
  readonly eventBus = createEventBus();
  private feedback: DocumentFeedback | undefined;

  constructor(feedback: DocumentFeedback) {
    this.feedback = feedback;
    this.eventBus.on("dialog", (payload) => this.feedback?.showDialog(payload as DialogRequest));
    this.eventBus.on("snackbar", (payload) => this.feedback?.showSnackbar(payload as SnackbarRequest));
    this.eventBus.on("route-change", (route) => this.feedback?.onRouteChange?.(route as string | Record<string, unknown>));
  }

  deliverTo(feedback: DocumentFeedback): void {
    this.feedback = feedback;
  }

  stopDelivering(): void {
    this.feedback = undefined;
  }
}

/**
 * The action interpreter of a mounted document, reporting to an event bus of its own.
 *
 * Both are made once and kept for as long as the document is mounted. An action can outlive
 * the render that started it (a `mutate` waits for the host), and what it emits when it settles
 * has to reach the listeners the document has then.
 *
 * `host` and `feedback` may be new objects on every render; after each commit the interpreter
 * and the listeners use the latest. A different `stateStore` gets a new interpreter on the same
 * bus, so an action that started on the old store still writes its result there.
 */
export function useDocumentRuntime(
  stateStore: DocumentStateStore | undefined,
  host: ActionHostContext,
  feedback: DocumentFeedback,
): ActionInterpreter {
  const [events] = useState(() => new DocumentEvents(feedback));

  const [bound, setBound] = useState(() => ({
    stateStore,
    interpreter: new ActionInterpreter({ ...host, stateStore, eventBus: events.eventBus }),
  }));
  let interpreter = bound.interpreter;
  if (bound.stateStore !== stateStore) {
    interpreter = new ActionInterpreter({ ...host, stateStore, eventBus: events.eventBus });
    setBound({ stateStore, interpreter });
  }

  useIsomorphicLayoutEffect(() => {
    events.deliverTo(feedback);
    interpreter.updateContext(host);
  });

  // An action that settles after the document is gone still writes to its store, but it no
  // longer moves the host to another route.
  useIsomorphicLayoutEffect(() => () => events.stopDelivering(), [events]);

  return interpreter;
}
