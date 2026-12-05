import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UIDocumentRenderer } from "../UIDocumentRenderer";
import { createDocumentState } from "../../state/createDocumentState";
import type { Action } from "../../types/actions";
import type { UIDLDocument, UIDLNode } from "../../types";

/**
 * An action that fails when it runs leaves the document on screen. Only a development build
 * used to say so, in the console. The host is told through `onError` (ADR-0017).
 */
const unknownAction = { launchRocket: { at: "dawn" } } as unknown as Action;

function documentWith(children: UIDLNode[]): UIDLDocument {
  return {
    version: "1.0.0",
    id: "orders",
    name: "Orders",
    root: { id: "page", type: "Column", children: [{ id: "title", type: "Text", props: { value: "Orders" } }, ...children] },
  };
}

function saveButton(onClick: Action[]): UIDLNode {
  return { id: "save", type: "Button", props: { label: "Save" }, events: { onClick } };
}

describe("an action that fails when it runs", () => {
  let warn: MockInstance;
  let error: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("leaves the document on screen and tells the host", () => {
    const onError = vi.fn();
    const onClick = [unknownAction];

    render(<UIDocumentRenderer document={documentWith([saveButton(onClick)])} onError={onError} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByText("Orders")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith({
      code: "UNKNOWN_ACTION",
      message: expect.stringContaining('no handler for key "launchRocket"'),
      source: "action",
      fatal: false,
      action: { sequence: onClick },
    });
  });

  it("carries INVALID_STATE for a state path a document may not write", () => {
    const onError = vi.fn();
    const onClick: Action[] = [{ setState: { path: "$data.orders.rows", value: [] } }];

    render(<UIDocumentRenderer document={documentWith([saveButton(onClick)])} onError={onError} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toMatchObject({ code: "INVALID_STATE", source: "action", fatal: false });
  });

  it("carries RUNTIME for an error without a code of the taxonomy", () => {
    const onError = vi.fn();
    const store = createDocumentState({}).getState();
    const readOnlyStore = {
      ...store,
      setState: () => {
        throw new Error("The store is read-only");
      },
    };
    const onClick: Action[] = [{ setState: { path: "saved", value: true } }];

    render(<UIDocumentRenderer document={documentWith([saveButton(onClick)])} stateStore={readOnlyStore} onError={onError} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith({
      code: "RUNTIME",
      message: "The store is read-only",
      source: "action",
      fatal: false,
      action: { sequence: onClick },
    });
  });

  it("is told every time the action fails", () => {
    const onError = vi.fn();

    render(<UIDocumentRenderer document={documentWith([saveButton([unknownAction])])} onError={onError} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onError).toHaveBeenCalledTimes(2);
  });

  it("is told to the onError the host passes now", () => {
    const first = vi.fn();
    const second = vi.fn();
    const document = documentWith([saveButton([unknownAction])]);
    const { rerender } = render(<UIDocumentRenderer document={document} onError={first} />);

    rerender(<UIDocumentRenderer document={document} onError={second} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("is told for an action a custom component of the host runs", () => {
    const onError = vi.fn();
    function Signature({ onAction }: Record<string, unknown>) {
      return <button onClick={() => (onAction as (action: Action) => void)(unknownAction)}>Sign</button>;
    }
    const signature: UIDLNode = { id: "signature", type: "custom", props: { component: "Signature" } };

    render(<UIDocumentRenderer document={documentWith([signature])} customComponents={{ Signature }} onError={onError} />);
    fireEvent.click(screen.getByRole("button", { name: "Sign" }));

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toMatchObject({ code: "UNKNOWN_ACTION", action: { sequence: [unknownAction] } });
  });

  it("is still named in the console of a development build", () => {
    render(<UIDocumentRenderer document={documentWith([saveButton([unknownAction])])} onError={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(warn).toHaveBeenCalledWith(
      "[uidl-runtime] Action execution failed:",
      expect.objectContaining({ code: "UNKNOWN_ACTION" }),
      expect.anything(),
    );
  });

  it("keeps what onError throws from the widget that ran the action", () => {
    const onError = vi.fn(() => {
      throw new Error("The logger is down");
    });

    render(<UIDocumentRenderer document={documentWith([saveButton([unknownAction])])} onError={onError} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(onError).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Orders")).toBeInTheDocument();
    expect(error).toHaveBeenCalledWith(expect.stringContaining("[uidl-runtime] onError threw"), expect.any(Error));
  });

  describe("after the action before it has settled", () => {
    const status: UIDLNode = { id: "status", type: "Text", testId: "status", props: { value: { $bind: "state.write.status" } } };

    function saveOrder(followUps: { onSuccess?: Action; onError?: Action }): UIDLNode {
      return saveButton([{ mutate: { operation: "create", collection: "Order", statusPath: "write.status", ...followUps } }]);
    }

    it("is told for an onSuccess that fails, and the write stays a success", async () => {
      const onError = vi.fn();
      const mutationHandler = vi.fn().mockResolvedValue({ id: "ORD-1" });

      render(
        <UIDocumentRenderer
          document={documentWith([saveOrder({ onSuccess: unknownAction }), status])}
          mutationHandler={mutationHandler}
          onError={onError}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
      expect(onError.mock.calls[0][0]).toMatchObject({ code: "UNKNOWN_ACTION", source: "action", fatal: false, action: unknownAction });
      expect(screen.getByTestId("status")).toHaveTextContent("success");
    });

    it("is told for an onError that fails", async () => {
      const onError = vi.fn();
      const mutationHandler = vi.fn().mockRejectedValue(new Error("The server said no"));

      render(
        <UIDocumentRenderer
          document={documentWith([saveOrder({ onError: unknownAction }), status])}
          mutationHandler={mutationHandler}
          onError={onError}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
      expect(onError.mock.calls[0][0]).toMatchObject({ code: "UNKNOWN_ACTION", source: "action", fatal: false, action: unknownAction });
      expect(screen.getByTestId("status")).toHaveTextContent("error");
    });

    it("is not told once the document is unmounted", async () => {
      const onError = vi.fn();
      let accept: (value: unknown) => void = () => undefined;
      const mutationHandler = vi.fn(() => new Promise<unknown>((resolve) => (accept = resolve)));

      const { unmount } = render(
        <UIDocumentRenderer
          document={documentWith([saveOrder({ onSuccess: unknownAction }), status])}
          mutationHandler={mutationHandler}
          onError={onError}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(mutationHandler).toHaveBeenCalledTimes(1));
      unmount();
      accept({ id: "ORD-1" });
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(warn).toHaveBeenCalledWith("[uidl-runtime] Action execution failed:", expect.objectContaining({ code: "UNKNOWN_ACTION" }), unknownAction);
      expect(onError).not.toHaveBeenCalled();
    });
  });

  it("tells nothing for an action that runs", () => {
    const onError = vi.fn();
    const onClick: Action[] = [{ setState: { path: "status", value: "Saved" } }];
    const status: UIDLNode = { id: "status", type: "Text", testId: "status", props: { value: { $bind: "state.status" } } };

    render(<UIDocumentRenderer document={{ ...documentWith([saveButton(onClick), status]), state: { status: "Draft" } }} onError={onError} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByTestId("status")).toHaveTextContent("Saved");
    expect(onError).not.toHaveBeenCalled();
  });
});
