import { describe, expect, it } from "vitest";
import { resolvePath } from "../../state/bindings";
import { queryDataSourceEntries } from "../../state/dataSources";
import type { UIDLDocument, UIDLNode } from "../../types";
import { validateUidlSemantic, type SemanticIssue } from "../validateSemantic";

function documentWith(root: UIDLNode): UIDLDocument {
  return { version: "1.0.0", id: "doc", name: "Doc", root };
}

function reservedSegmentIssues(document: UIDLDocument): SemanticIssue[] {
  return validateUidlSemantic(document).issues.filter((issue) => issue.code === "RESERVED_PATH_SEGMENT");
}

describe("validateUidlSemantic: path segments that no path resolves", () => {
  it("reports a binding that reads undefined although the model holds the value", () => {
    const model = { state: { project: { constructor: { name: "Main contractor" } } } };
    const document = documentWith({ id: "builder", type: "Text", props: { value: { $bind: "state.project.constructor.name" } } });

    expect(resolvePath("state.project.constructor.name", model)).toBeUndefined();
    expect(validateUidlSemantic(document).issues).toEqual([
      {
        code: "RESERVED_PATH_SEGMENT",
        message:
          'Binding path "state.project.constructor.name" names "constructor", which addresses an object\'s prototype, not a value in the model. It resolves to undefined.',
        path: "root.props.value",
        nodeId: "builder",
      },
    ]);
  });

  it.each(["__proto__", "constructor", "prototype"])("reports %s in a binding, in a path and in the collection of an aggregate", (segment) => {
    const document = documentWith({
      id: "summary",
      type: "Text",
      props: {
        value: { $bind: `state.${segment}.name` },
        total: { $expr: { agg: "count", over: `data.rows.${segment}` } },
      },
      visibility: { condition: { "==": [{ path: `session.user.${segment}` }, "admin"] } },
    });

    expect(reservedSegmentIssues(document).map((issue) => [issue.path, issue.nodeId])).toEqual([
      ["root.props.value", "summary"],
      ["root.props.total.$expr.over", "summary"],
      ["root.visibility.condition.==[0].path", "summary"],
    ]);
  });

  it("reports a segment in a binding to the event of an action", () => {
    const document = documentWith({
      id: "name",
      type: "TextField",
      events: { onChange: [{ setState: { path: "name", value: { $bind: "event.target.constructor.name" } } }] },
    });

    expect(reservedSegmentIssues(document).map((issue) => [issue.path, issue.nodeId])).toEqual([
      ["root.events.onChange[0].setState.value", "name"],
    ]);
  });

  it("reports a data source that is declared under such a name, which the runtime does not fetch", () => {
    const document: UIDLDocument = {
      ...documentWith({ id: "page", type: "Column" }),
      dataSources: JSON.parse('{"__proto__": {"$query": {"collection": "Invoice"}}, "invoices": {"$query": {"collection": "Invoice"}}}'),
    };

    expect(queryDataSourceEntries(document.dataSources).map(([name]) => name)).toEqual(["invoices"]);
    expect(validateUidlSemantic(document).issues).toEqual([
      {
        code: "RESERVED_PATH_SEGMENT",
        message:
          'Data source "__proto__" names "__proto__", which addresses an object\'s prototype, not a value in the model. It is not fetched, not subscribed to and not exposed.',
        path: "dataSources.__proto__",
      },
    ]);
  });

  it("accepts a name that only contains one of the three", () => {
    const document: UIDLDocument = {
      ...documentWith({
        id: "page",
        type: "Text",
        props: { value: { $bind: "state.prototypeId" }, count: { $expr: { path: "data.constructors.total" } } },
      }),
      dataSources: { constructors: { $query: { collection: "Contractor" } } },
    };

    expect(validateUidlSemantic(document).issues).toEqual([]);
  });

  it("reports a path without a scope as that alone", () => {
    const document = documentWith({ id: "page", type: "Text", props: { value: { $bind: "window.constructor" } } });

    expect(validateUidlSemantic(document).issues.map((issue) => issue.code)).toEqual(["INVALID_BINDING_SCOPE"]);
  });

  it("leaves a state path that an action writes to the report of that path", () => {
    const document = documentWith({
      id: "go",
      type: "Button",
      props: { label: "Go" },
      events: { onClick: [{ setState: { path: "__proto__.polluted", value: 1 } }] },
    });

    expect(validateUidlSemantic(document).issues.map((issue) => issue.code)).toEqual(["INVALID_STATE_PATH"]);
  });
});
