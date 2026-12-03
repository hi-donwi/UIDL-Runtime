import { describe, expect, it } from "vitest";
import type { UIDLDocument, UIDLNode } from "../../types";
import { createEditorStore } from "../store";

type EditorStoreHook = ReturnType<typeof createEditorStore>;

function documentOf(root: UIDLNode): UIDLDocument {
  return { version: "1.0.0", id: "editing", name: "Editing", root };
}

/** `root` holds the text `a` and the column `box`, which holds the text `b`. */
function sample(): UIDLDocument {
  return documentOf({
    id: "root",
    type: "Column",
    children: [
      { id: "a", type: "Text", props: { value: "old" } },
      { id: "box", type: "Column", children: [{ id: "b", type: "Text", props: { value: "inside" } }] },
    ],
  });
}

function nodesOf(node: UIDLNode): UIDLNode[] {
  const below = [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()];
  return [node, ...below.flatMap(nodesOf)];
}

/** The node as the document holds it, not as the node map of the store does. */
function nodeOf(store: EditorStoreHook, id: string): UIDLNode | undefined {
  return nodesOf(store.getState().document.root).find((node) => node.id === id);
}

/** The ids of the tree, each followed by its children in brackets. */
function shape(node: UIDLNode): string {
  const children = node.children ?? [];
  return children.length > 0 ? `${node.id}(${children.map(shape).join(",")})` : node.id;
}

describe("createEditorStore · an edit stays", () => {
  it("keeps an edit to a node when a sibling is added after it", () => {
    const store = createEditorStore(sample());

    store.getState().updateNode("a", { props: { value: "new" } });
    store.getState().addChild("root", "Text");

    expect(nodeOf(store, "a")?.props).toEqual({ value: "new" });
  });

  it("keeps an edit to a node when its parent is edited after it", () => {
    const store = createEditorStore(sample());

    store.getState().updateNode("b", { props: { value: "changed" } });
    store.getState().updateNode("box", { style: { padding: "p-4" } });

    expect(nodeOf(store, "b")?.props).toEqual({ value: "changed" });
  });

  it("keeps an edit to a node when a sibling is deleted after it", () => {
    const store = createEditorStore(sample());

    store.getState().updateNode("a", { props: { value: "new" } });
    store.getState().deleteNode("box");

    expect(nodeOf(store, "a")?.props).toEqual({ value: "new" });
  });

  it("holds in its node map the nodes of the document, as the document holds them", () => {
    const store = createEditorStore(sample());

    store.getState().updateNode("b", { props: { value: "changed" } });
    store.getState().addChild("box", "Text");
    store.getState().moveNode("a", "box", 0);

    const { document, flatNodeMap } = store.getState();
    const nodes = nodesOf(document.root);
    expect([...flatNodeMap.keys()].sort()).toEqual(nodes.map((node) => node.id).sort());
    for (const node of nodes) expect(flatNodeMap.get(node.id)).toBe(node);
  });

  it("copies only the nodes on the path to the node it changes", () => {
    const store = createEditorStore(sample());
    const before = store.getState().document.root;

    store.getState().updateNode("b", { props: { value: "changed" } });

    const after = store.getState().document.root;
    expect(after).not.toBe(before);
    expect(after.children?.[1]).not.toBe(before.children?.[1]);
    expect(after.children?.[0]).toBe(before.children?.[0]);
  });
});

describe("createEditorStore · adding and deleting", () => {
  it("adds a child to the root of a store that starts without a document", () => {
    const store = createEditorStore();

    store.getState().addChild(store.getState().document.root.id, "Text");

    expect(store.getState().document.root.children).toHaveLength(1);
  });

  it("adds a child at the index it is given", () => {
    const store = createEditorStore(sample());

    store.getState().addChild("root", "Divider", 1);

    expect(store.getState().document.root.children?.map((child) => child.type)).toEqual(["Text", "Divider", "Column"]);
  });

  it("forgets a deleted node and what was under it, and selects its parent when the selection was under it", () => {
    const store = createEditorStore(sample());
    store.getState().selectNode("b");

    store.getState().deleteNode("box");

    expect(store.getState().flatNodeMap.has("box")).toBe(false);
    expect(store.getState().flatNodeMap.has("b")).toBe(false);
    expect(store.getState().selectedNodeId).toBe("root");
  });
});

describe("createEditorStore · moving a node", () => {
  it.each([
    ["box", "box"],
    ["box", "b"],
  ])("leaves the document as it was when %s is moved into %s, which is in its own subtree", (nodeId, target) => {
    const store = createEditorStore(sample());
    const before = store.getState().document;

    store.getState().moveNode(nodeId, target);

    expect(store.getState().document).toBe(before);
    expect(shape(store.getState().document.root)).toBe("root(a,box(b))");
    expect(store.getState().canUndo).toBe(false);
  });

  it("moves a node, with what is under it, to the index it is given under another parent", () => {
    const store = createEditorStore(
      documentOf({
        id: "root",
        type: "Column",
        children: [
          { id: "left", type: "Column", children: [{ id: "l1", type: "Column", children: [{ id: "deep", type: "Text" }] }] },
          { id: "right", type: "Column", children: [{ id: "r1", type: "Text" }, { id: "r2", type: "Text" }] },
        ],
      }),
    );

    store.getState().moveNode("l1", "right", 1);

    expect(shape(store.getState().document.root)).toBe("root(left,right(r1,l1(deep),r2))");
  });

  it("moves a node among its siblings to the index it is given once it has left its place", () => {
    const store = createEditorStore(sample());

    store.getState().moveNode("a", "root", 1);

    expect(shape(store.getState().document.root)).toBe("root(box(b),a)");
  });
});
