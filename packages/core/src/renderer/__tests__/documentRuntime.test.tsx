import { StrictMode, useEffect, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { createDocumentState } from "../../state/createDocumentState";
import type { UIDLDocument, UIDLNode } from "../../types";
import type { Action } from "../../types/actions";

/**
 * A mounted document has one event bus and one action interpreter for as long as it is
 * mounted. An action that is still running when the document re-renders must report to the
 * listeners the document has now, and a write that lands while the document is mounting must
 * be rendered.
 */
function documentWith(root: UIDLNode): UIDLDocument {
  return { version: "1.0.0", id: "runtime", name: "Runtime", root };
}

function button(label: string, onClick: Action[]): UIDLNode {
  return { id: label.toLowerCase(), type: "Button", props: { label }, events: { onClick } };
}

/** A host handler that the test settles by hand, so no assertion depends on a timer. */
function pendingCall<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

/** A host component that runs `action` once, in the effect of its own mount. */
function runsOnMount(action: Action) {
  return function OnMount({ onAction }: { onAction?: (action: Action) => void }) {
    const ran = useRef(false);
    useEffect(() => {
      if (ran.current) return;
      ran.current = true;
      onAction?.(action);
    });
    return null;
  };
}

describe("a mounted document", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("feedback of an action that outlives a render", () => {
    it("shows the onSuccess snackbar of a mutation that writes its status to state", async () => {
      const call = pendingCall<{ id: string }>();
      const store = createDocumentState({}).getState();
      const save: Action = {
        mutate: { operation: "create", collection: "Invoice", statusPath: "save.status", onSuccess: { showSnackbar: { message: "Invoice saved" } } },
      };

      render(<UIDocumentRenderer document={documentWith(button("Save", [save]))} stateStore={store} mutationHandler={() => call.promise} />);
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      expect(store.getValue("save.status")).toBe("loading");
      await act(async () => call.resolve({ id: "SINV-001" }));

      expect(await screen.findByText("Invoice saved")).toBeInTheDocument();
    });

    it("shows the snackbar when other state changes while the host is still working", async () => {
      const call = pendingCall<{ id: string }>();
      const store = createDocumentState({}).getState();
      const save: Action = { mutate: { operation: "create", collection: "Invoice", onSuccess: { showSnackbar: { message: "Invoice saved" } } } };

      render(<UIDocumentRenderer document={documentWith(button("Save", [save]))} stateStore={store} mutationHandler={() => call.promise} />);
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      act(() => store.setState("form.note", "typed while saving"));
      await act(async () => call.resolve({ id: "SINV-001" }));

      expect(await screen.findByText("Invoice saved")).toBeInTheDocument();
    });

    it("shows the failure of a mutation that writes its status to state", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const call = pendingCall<{ id: string }>();
      const store = createDocumentState({}).getState();
      const save: Action = { mutate: { operation: "create", collection: "Invoice", statusPath: "save.status" } };

      render(<UIDocumentRenderer document={documentWith(button("Save", [save]))} stateStore={store} mutationHandler={() => call.promise} />);
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await act(async () => call.reject(new Error("The period is closed")));

      expect(await screen.findByRole("alert")).toHaveTextContent("The period is closed");
      expect(store.getValue("save.status")).toBe("error");
    });

    it("opens the dialog an onSuccess action asks for after the status was written", async () => {
      const call = pendingCall<{ id: string }>();
      const store = createDocumentState({}).getState();
      const post: Action = {
        command: { name: "invoice.post", statusPath: "post.status", onSuccess: { showDialog: { title: "Posted", content: "The invoice is posted." } } },
      };

      render(<UIDocumentRenderer document={documentWith(button("Post", [post]))} stateStore={store} commandHandler={() => call.promise} />);
      fireEvent.click(screen.getByRole("button", { name: "Post" }));
      await act(async () => call.resolve({ id: "SINV-001" }));

      expect(await screen.findByText("The invoice is posted.")).toBeInTheDocument();
    });

    it("shows the snackbar under StrictMode", async () => {
      const call = pendingCall<{ id: string }>();
      const store = createDocumentState({}).getState();
      const save: Action = {
        mutate: { operation: "create", collection: "Invoice", statusPath: "save.status", onSuccess: { showSnackbar: { message: "Invoice saved" } } },
      };

      render(
        <StrictMode>
          <UIDocumentRenderer document={documentWith(button("Save", [save]))} stateStore={store} mutationHandler={() => call.promise} />
        </StrictMode>,
      );
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await act(async () => call.resolve({ id: "SINV-001" }));

      expect(await screen.findByText("Invoice saved")).toBeInTheDocument();
    });
  });

  describe("after it is unmounted", () => {
    it("lets an action finish on its store without moving the host to another route", async () => {
      const call = pendingCall<{ id: string }>();
      const onRouteChange = vi.fn();
      const store = createDocumentState({}).getState();
      const save: Action = {
        mutate: { operation: "create", collection: "Invoice", statusPath: "save.status", onSuccess: { navigate: { route: "/invoices" } } },
      };

      const view = render(
        <UIDocumentRenderer
          document={documentWith(button("Save", [save]))}
          stateStore={store}
          mutationHandler={() => call.promise}
          onRouteChange={onRouteChange}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      view.unmount();
      call.resolve({ id: "SINV-001" });
      await waitFor(() => expect(store.getValue("save.status")).toBe("success"));

      expect(onRouteChange).not.toHaveBeenCalled();
    });

    it("delivers feedback again when React mounts it a second time under StrictMode", () => {
      const onRouteChange = vi.fn();
      const store = createDocumentState({}).getState();
      const open: Action = { navigate: { route: "/invoices" } };

      render(
        <StrictMode>
          <UIDocumentRenderer document={documentWith(button("Open", [open]))} stateStore={store} onRouteChange={onRouteChange} />
        </StrictMode>,
      );
      act(() => store.setState("form.note", "typed"));
      fireEvent.click(screen.getByRole("button", { name: "Open" }));

      expect(onRouteChange).toHaveBeenCalledTimes(1);
    });
  });

  describe("when the host swaps the state store", () => {
    it("lets an action finish on the store it started on, and still shows its feedback", async () => {
      const call = pendingCall<{ id: string }>();
      const first = createDocumentState({}).getState();
      const second = createDocumentState({}).getState();
      const save: Action = {
        mutate: { operation: "create", collection: "Invoice", statusPath: "save.status", onSuccess: { showSnackbar: { message: "Invoice saved" } } },
      };
      const document = documentWith(button("Save", [save]));
      const mutationHandler = () => call.promise;

      const view = render(<UIDocumentRenderer document={document} stateStore={first} mutationHandler={mutationHandler} />);
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      view.rerender(<UIDocumentRenderer document={document} stateStore={second} mutationHandler={mutationHandler} />);
      await act(async () => call.resolve({ id: "SINV-001" }));

      expect(await screen.findByText("Invoice saved")).toBeInTheDocument();
      expect(first.getValue("save.status")).toBe("success");
      expect(second.getValue("save")).toBeUndefined();
    });

    it("writes the next action to the store the host passes now", () => {
      const first = createDocumentState({}).getState();
      const second = createDocumentState({}).getState();
      const document = documentWith(button("Mark", [{ setState: { path: "marked", value: true } }]));

      const view = render(<UIDocumentRenderer document={document} stateStore={first} />);
      view.rerender(<UIDocumentRenderer document={document} stateStore={second} />);
      fireEvent.click(screen.getByRole("button", { name: "Mark" }));

      expect(second.getValue("marked")).toBe(true);
      expect(first.getValue("marked")).toBeUndefined();
    });
  });

  describe("while it mounts", () => {
    it("renders a state change that a host component makes in its mount effect", async () => {
      const store = createDocumentState({ stage: "Waiting" }).getState();
      const root: UIDLNode = {
        id: "page",
        type: "Column",
        children: [
          { id: "init", type: "custom", props: { component: "Init" } },
          { id: "stage", type: "Text", props: { value: { $bind: "state.stage" } } },
        ],
      };

      render(
        <UIDocumentRenderer
          document={documentWith(root)}
          stateStore={store}
          customComponents={{ Init: runsOnMount({ setState: { path: "stage", value: "Ready" } }) }}
        />,
      );

      expect(await screen.findByText("Ready")).toBeInTheDocument();
    });

    it("shows feedback that a host component asks for in its mount effect", async () => {
      const store = createDocumentState({}).getState();

      render(
        <UIDocumentRenderer
          document={documentWith({ id: "init", type: "custom", props: { component: "Init" } })}
          stateStore={store}
          customComponents={{ Init: runsOnMount({ showSnackbar: { message: "Welcome back" } }) }}
        />,
      );

      expect(await screen.findByText("Welcome back")).toBeInTheDocument();
    });
  });

  describe("limits and host callbacks across renders", () => {
    it("counts api calls in flight across a state change", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
      vi.stubGlobal("fetch", fetchMock);
      const store = createDocumentState({}).getState();
      const load: Action = { api: { url: "https://api.example.test/items", method: "GET" } };

      render(
        <UIDocumentRenderer
          document={documentWith(button("Load", [load]))}
          stateStore={store}
          apiAllowlist={["api.example.test"]}
          apiMaxConcurrentCalls={1}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Load" }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      act(() => store.setState("form.note", "typed while loading"));
      fireEvent.click(screen.getByRole("button", { name: "Load" }));

      expect(await screen.findByText("Too many API requests in flight")).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("reports a route change once, however often the document has re-rendered", () => {
      const onRouteChange = vi.fn();
      const store = createDocumentState({}).getState();
      const open: Action = { navigate: { route: "/invoices" } };

      render(<UIDocumentRenderer document={documentWith(button("Open", [open]))} stateStore={store} onRouteChange={onRouteChange} />);
      act(() => store.setState("form.note", "first"));
      act(() => store.setState("form.note", "second"));
      fireEvent.click(screen.getByRole("button", { name: "Open" }));

      expect(onRouteChange).toHaveBeenCalledTimes(1);
      expect(onRouteChange).toHaveBeenCalledWith("/invoices");
    });

    it("reports a route change once under StrictMode", () => {
      const onRouteChange = vi.fn();
      const open: Action = { navigate: { route: "/invoices" } };

      render(
        <StrictMode>
          <UIDocumentRenderer document={documentWith(button("Open", [open]))} onRouteChange={onRouteChange} />
        </StrictMode>,
      );
      fireEvent.click(screen.getByRole("button", { name: "Open" }));

      expect(onRouteChange).toHaveBeenCalledTimes(1);
    });

    it("calls the handlers the host passes now, not the ones it mounted with", async () => {
      const store = createDocumentState({}).getState();
      const first = { onRouteChange: vi.fn(), mutationHandler: vi.fn().mockResolvedValue({}) };
      const second = { onRouteChange: vi.fn(), mutationHandler: vi.fn().mockResolvedValue({}) };
      const root: UIDLNode = {
        id: "page",
        type: "Column",
        children: [
          button("Open", [{ navigate: { route: "/invoices" } }]),
          button("Save", [{ mutate: { operation: "create", collection: "Invoice" } }]),
        ],
      };
      const document = documentWith(root);

      const view = render(<UIDocumentRenderer document={document} stateStore={store} {...first} />);
      view.rerender(<UIDocumentRenderer document={document} stateStore={store} {...second} />);
      fireEvent.click(screen.getByRole("button", { name: "Open" }));
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      await waitFor(() => expect(second.mutationHandler).toHaveBeenCalledTimes(1));
      expect(second.onRouteChange).toHaveBeenCalledTimes(1);
      expect(first.onRouteChange).not.toHaveBeenCalled();
      expect(first.mutationHandler).not.toHaveBeenCalled();
    });

    it("evaluates an action's expression against the data sources the host passes now", () => {
      const store = createDocumentState({}).getState();
      const copy: Action = { setState: { path: "copied", value: { $expr: { path: "data.items" } } } };
      const document = documentWith(button("Copy", [copy]));

      const view = render(<UIDocumentRenderer document={document} stateStore={store} dataSources={{ items: [{ id: "A" }] }} />);
      view.rerender(<UIDocumentRenderer document={document} stateStore={store} dataSources={{ items: [{ id: "A" }, { id: "B" }] }} />);
      fireEvent.click(screen.getByRole("button", { name: "Copy" }));

      expect(store.getValue("copied")).toEqual([{ id: "A" }, { id: "B" }]);
    });
  });
});
