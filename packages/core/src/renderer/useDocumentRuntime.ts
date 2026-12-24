import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { createEventBus } from "../actions/eventBus";
import { ActionInterpreter, type ActionHostContext, type ActionReport } from "../actions/interpreter";
import { createDocumentState, type DocumentStateStore } from "../state/createDocumentState";
import type { UIDLDocument } from "../types";

export interface DialogRequest {
  title: string;
  content: string;
}

export interface SnackbarRequest {
  message: string;
  duration?: number;
  /** `error` where the runtime reports an action that failed. A `showSnackbar` action sets none. */
  tone?: "error";
}

/** What a mounted document does with the feedback its actions ask for. */
export interface DocumentFeedback {
  showDialog: (dialog: DialogRequest) => void;
  showSnackbar: (snackbar: SnackbarRequest) => void;
  onRouteChange?: (route: string | Record<string, unknown>) => void;
  /** Told about an action that failed when an event ran it (`action-error` on the event bus). */
  onActionError?: (report: ActionReport) => void;
}

// React 18 warns about a layout effect during server rendering, where no effect runs at all.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** The state a document keeps for itself, and the document it was made for. */
interface OwnState {
  documentId: string;
  initialState: Record<string, unknown> | undefined;
  /** `initialState` as JSON, or `undefined` when JSON cannot express it. */
  fingerprint: string | undefined;
  store: DocumentStateStore;
}

const NO_STATE_FINGERPRINT = "{}";

// A host that builds its document while it renders passes a new state object every time. The
// state store never changes the object it started from, so its fingerprint is computed once.
const fingerprints = new WeakMap<object, string | undefined>();

function fingerprintOf(state: Record<string, unknown> | undefined): string | undefined {
  if (typeof state !== "object" || state === null) return NO_STATE_FINGERPRINT;
  if (fingerprints.has(state)) return fingerprints.get(state);

  let fingerprint: string | undefined;
  try {
    fingerprint = JSON.stringify(state);
  } catch {
    // A cycle or a BigInt: such state is the same state only when it is the same object.
    fingerprint = undefined;
  }
  fingerprints.set(state, fingerprint);
  return fingerprint;
}

function createOwnState(document: UIDLDocument): OwnState {
  return {
    documentId: document.id,
    initialState: document.state,
    fingerprint: fingerprintOf(document.state),
    store: createDocumentState(document.state).getState(),
  };
}

function isStateOf(own: OwnState, document: UIDLDocument): boolean {
  if (own.documentId !== document.id) return false;
  if (own.initialState === document.state) return true;
  return own.fingerprint !== undefined && own.fingerprint === fingerprintOf(document.state);
}

/**
 * The state store a mounted document works on: the host's, or one of its own when the host
 * passes none.
 *
 * Its own store starts from `document.state` and is kept for as long as the host passes the
 * same document, as the same object or as an equal copy. Another `id` or other initial state
 * gets a new store, so a host that updates the screen by passing a new document is obeyed.
 * The document itself is not changed: the store writes into copies (`withValueAt`).
 */
export function useDocumentStateStore(document: UIDLDocument, hostStore: DocumentStateStore | undefined): DocumentStateStore {
  const [own, setOwn] = useState<OwnState | null>(() => (hostStore ? null : createOwnState(document)));

  if (hostStore) {
    // The host owns the state from here on. Without its store the document starts over.
    if (own !== null) setOwn(null);
    return hostStore;
  }
  if (own !== null && isStateOf(own, document)) return own.store;

  const next = createOwnState(document);
  setOwn(next);
  return next.store;
}

/**
 * The whole state of `stateStore`, read again whenever the store reports a write.
 *
 * React compares what the store holds when the subscription starts with what was rendered, so
 * a write that lands while the document is still mounting is rendered as well.
 */
export function useStoreState(stateStore: DocumentStateStore): Record<string, unknown> {
  const subscribe = useCallback((onChange: () => void) => stateStore.subscribe(onChange), [stateStore]);
  const getSnapshot = useCallback(() => stateStore.getValue() as Record<string, unknown>, [stateStore]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * The event bus of a mounted document, and the delivery of what its actions ask the host for:
 * a dialog, a snackbar, a route change. The report of an action that failed goes the same way.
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
    this.eventBus.on("action-error", (report) => this.feedback?.onActionError?.(report as ActionReport));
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
  stateStore: DocumentStateStore,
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
