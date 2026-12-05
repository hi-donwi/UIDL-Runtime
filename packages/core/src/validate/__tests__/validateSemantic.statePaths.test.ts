import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionInterpreter, type ActionReport } from "../../actions/interpreter";
import { createDocumentState } from "../../state/createDocumentState";
import type { UIDLDocument } from "../../types";
import type { Action } from "../../types/actions";
import { validateUidlSemantic, type SemanticIssue } from "../validateSemantic";

/** Every field through which a document action names a state path to write. */
const WRITERS: Array<[field: string, build: (path: unknown) => unknown]> = [
  ["setState.path", (path) => ({ setState: { path, value: "written" } })],
  ["mutate.statusPath", (path) => ({ mutate: { operation: "create", collection: "Invoice", statusPath: path } })],
  ["mutate.errorPath", (path) => ({ mutate: { operation: "create", collection: "Invoice", errorPath: path } })],
  ["mutate.fieldErrorsPath", (path) => ({ mutate: { operation: "create", collection: "Invoice", fieldErrorsPath: path } })],
  ["mutate.resultPath", (path) => ({ mutate: { operation: "create", collection: "Invoice", resultPath: path } })],
  ["command.statusPath", (path) => ({ command: { name: "invoice.post", statusPath: path } })],
  ["command.errorPath", (path) => ({ command: { name: "invoice.post", errorPath: path } })],
  ["command.resultPath", (path) => ({ command: { name: "invoice.post", resultPath: path } })],
  ["download.statusPath", (path) => ({ download: { url: "/files/invoice.pdf", statusPath: path } })],
  ["download.errorPath", (path) => ({ download: { url: "/files/invoice.pdf", errorPath: path } })],
  ["download.resultPath", (path) => ({ download: { url: "/files/invoice.pdf", resultPath: path } })],
  ["api.dataSource", (path) => ({ api: { url: "https://api.example.test/invoices", method: "GET", dataSource: path } })],
];

const REFUSED_PATHS = ["$data.invoices.rows", "state.$data.invoices.rows", "__proto__.polluted", "settings.constructor.polluted"];

/** A document whose button runs `action`. */
function documentWith(action: unknown): UIDLDocument {
  return {
    version: "1.0.0",
    id: "doc",
    name: "Doc",
    root: { id: "save", type: "Button", props: { label: "Save" }, events: { onClick: [action] } },
  };
}

function statePathIssues(action: unknown): SemanticIssue[] {
  return validateUidlSemantic(documentWith(action)).issues.filter((issue) => issue.code === "INVALID_STATE_PATH");
}

/** What the interpreter says when the action runs. No host handler is there to be called. */
function runReport(action: unknown): ActionReport {
  return new ActionInterpreter({ stateStore: createDocumentState({}).getState() }).run(action as Action);
}

describe("validateUidlSemantic: state paths an action may not write", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe.each(WRITERS)("%s", (field, build) => {
    it.each(REFUSED_PATHS)("reports %s, in the words the interpreter refuses it with", (path) => {
      const action = build(path);

      const issues = statePathIssues(action);

      expect(issues.map((issue) => [issue.path, issue.nodeId])).toEqual([[`root.events.onClick[0].${field}`, "save"]]);
      expect(issues[0].message).toContain(`${field} "${path}"`);
      expect(runReport(action).error).toEqual({ code: "INVALID_STATE", message: `Action execution failed: ${issues[0].message}` });
    });

    it("accepts a path into the document's own state", () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("[]", { headers: { "content-type": "application/json" } })));
      const action = build("form.save");

      expect(validateUidlSemantic(documentWith(action)).issues).toEqual([]);
      expect(runReport(action).ok).toBe(true);
    });
  });

  it("names the field, the path and the reason", () => {
    const action = { setState: { path: "$data.invoices.rows", value: [] } };

    expect(validateUidlSemantic(documentWith(action)).issues).toEqual([
      {
        code: "INVALID_STATE_PATH",
        message:
          'setState.path "$data.invoices.rows" targets the reserved $data envelope. Documents may read state.$data.* but must not write it.',
        path: "root.events.onClick[0].setState.path",
        nodeId: "save",
      },
    ]);
  });

  it("reports every refused path of an action, where the interpreter stops at the first", () => {
    const action = {
      mutate: {
        operation: "create",
        collection: "Invoice",
        statusPath: "$data.invoices.status",
        errorPath: "save.error",
        fieldErrorsPath: "__proto__.fieldErrors",
        resultPath: "state.$data",
      },
    };

    expect(statePathIssues(action).map((issue) => issue.path)).toEqual([
      "root.events.onClick[0].mutate.statusPath",
      "root.events.onClick[0].mutate.fieldErrorsPath",
      "root.events.onClick[0].mutate.resultPath",
    ]);
  });

  it("reports the path of an action wherever the action is nested", () => {
    const write = (path: string) => ({ setState: { path, value: 1 } });
    const action = {
      sequence: [
        { if: { condition: { path: "state.ready" }, then: write("$data.a"), else: write("$data.b") } },
        { mutate: { operation: "create", collection: "Invoice", onSuccess: write("$data.c"), onError: write("$data.d") } },
        { command: { name: "invoice.post", onSuccess: { download: { url: "/files/invoice.pdf", resultPath: "$data.e" } } } },
        { query: { target: "invoices", onSuccess: write("$data.f") } },
      ],
    };

    expect(statePathIssues(action).map((issue) => issue.path)).toEqual([
      "root.events.onClick[0].sequence[0].if.then.setState.path",
      "root.events.onClick[0].sequence[0].if.else.setState.path",
      "root.events.onClick[0].sequence[1].mutate.onSuccess.setState.path",
      "root.events.onClick[0].sequence[1].mutate.onError.setState.path",
      "root.events.onClick[0].sequence[2].command.onSuccess.download.resultPath",
      "root.events.onClick[0].sequence[3].query.onSuccess.setState.path",
    ]);
  });

  it.each([
    ["an empty path", { setState: { path: "", value: 1 } }],
    ["a path that is not a string", { setState: { path: 5, value: 1 } }],
    ["no path at all", { setState: { value: 1 } }],
  ])("reports a setState with %s, which the interpreter refuses", (_name, action) => {
    expect(statePathIssues(action)).toEqual([
      {
        code: "INVALID_STATE_PATH",
        message: "setState.path must be a non-empty state path.",
        path: "root.events.onClick[0].setState.path",
        nodeId: "save",
      },
    ]);
    expect(runReport(action).error?.code).toBe("INVALID_STATE");
  });

  it("does not report a path that an action leaves out or leaves empty, because it is not written", () => {
    const action = { mutate: { operation: "create", collection: "Invoice", statusPath: "", errorPath: "save.error" } };

    expect(validateUidlSemantic(documentWith(action)).issues).toEqual([]);
    expect(runReport(action).ok).toBe(true);
  });

  it("does not take a key that every object inherits for a kind of action", () => {
    const action = { constructor: { path: "$data.invoices.rows" }, toString: { statusPath: "$data.invoices.status" } };

    expect(statePathIssues(action)).toEqual([]);
  });
});
