import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ActionInterpreter } from "../actions/interpreter";
import { evaluate } from "../expr/evaluate";
import { UIDocumentRenderer } from "../renderer/UIDocumentRenderer";
import { createDocumentState } from "../state/createDocumentState";
import { isQueryDataSource } from "../state/dataSources";
import { validateUidlSemantic } from "../validate/validateSemantic";
import type { UIDLDocument } from "../types";

/**
 * The runtime shares its page with code it does not control. When some of that code leaves a
 * key on `Object.prototype`, every object in a document appears to carry it. A document must
 * keep meaning what its author wrote: only a key the document itself holds selects behaviour.
 */
function withInheritedKeys<T>(keys: Record<string, unknown>, run: () => T): T {
  const objectPrototype = Object.prototype as Record<string, unknown>;
  const names = Object.keys(keys);
  for (const name of names) objectPrototype[name] = keys[name];
  try {
    return run();
  } finally {
    for (const name of names) delete objectPrototype[name];
  }
}

function tableDocument(): UIDLDocument {
  return {
    version: "1.0.0",
    id: "references",
    name: "References",
    dataSources: { rows: [{ id: "R-1" }] },
    root: {
      id: "table",
      type: "DataTable",
      props: { dataSource: "rows", columns: [{ key: "id", label: "Reference" }] },
    },
  };
}

describe("a key inherited from Object.prototype", () => {
  it("does not replace the kind of an action", () => {
    const store = createDocumentState({});
    const interpreter = new ActionInterpreter({ stateStore: store.getState() });

    const report = withInheritedKeys({ sequence: [] }, () => interpreter.run({ setState: { path: "saved", value: 1 } }));

    expect(report.ok).toBe(true);
    expect(store.getState().state.saved).toBe(1);
  });

  it("does not turn a literal action value into a binding", () => {
    const store = createDocumentState({});
    const interpreter = new ActionInterpreter({ stateStore: store.getState() });

    withInheritedKeys({ $bind: "event.other" }, () =>
      interpreter.run({ setState: { path: "filters", value: { status: "Paid" } } }, { other: "from the event" }),
    );

    expect(store.getState().state.filters).toEqual({ status: "Paid" });
  });

  it("does not replace the operator of an expression", () => {
    const scope = { state: { total: 5 } };

    const result = withInheritedKeys({ literal: "inherited" }, () =>
      evaluate({ "==": [{ path: "state.total" }, { literal: 5 }] }, scope),
    );

    expect(result).toBe(true);
  });

  it("does not redirect a path operand to another binding", () => {
    const scope = { state: { total: 5, other: "elsewhere" } };

    const result = withInheritedKeys({ $bind: "state.other" }, () => evaluate({ path: "state.total" }, scope));

    expect(result).toBe(5);
  });

  it("does not make an inline data source a query", () => {
    const result = withInheritedKeys({ $query: { collection: "Invoice" } }, () => isQueryDataSource([{ id: "R-1" }]));

    expect(result).toBe(false);
  });

  it("does not turn a literal prop into a binding", () => {
    withInheritedKeys({ $bind: "state.missing" }, () => {
      render(<UIDocumentRenderer document={tableDocument()} />);
    });

    expect(screen.getByText("Reference")).toBeInTheDocument();
    expect(screen.getByText("R-1")).toBeInTheDocument();
  });

  it("does not make the validator read every object as a binding", () => {
    const result = withInheritedKeys({ $bind: "nowhere" }, () => validateUidlSemantic(tableDocument()));

    expect(result.issues).toEqual([]);
  });

  it("does not make the validator read every object as an expression", () => {
    const unreadable = { "==": 5 };
    const document = tableDocument();
    document.root.visibility = {};
    document.root.props = { ...document.root.props, rowActions: [{ label: "Open" }] };

    const result = withInheritedKeys({ $expr: unreadable, condition: unreadable, visibleWhen: unreadable }, () =>
      validateUidlSemantic(document),
    );

    expect(result.issues).toEqual([]);
  });
});
