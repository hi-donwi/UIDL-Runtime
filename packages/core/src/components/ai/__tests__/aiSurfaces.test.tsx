import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  ApprovalDiff,
  ConversationThread,
  createAiRegistry,
  defaultRegistry,
  DocumentSchema,
  MissionTimeline,
  SourceCitations,
  UIDocumentRenderer,
  validateUidlSemantic,
  type UIDLDocument,
} from "../../../index";

const restricted = { id: "source-hidden", title: "Internal notes", audience: "internal" } as const;
const assistant = { id: "a", role: "assistant", content: "Sensitive answer", audience: "public" } as const;
const source = { id: "source-visible", title: "Guide", audience: "public" } as const;

describe("opt-in AI surfaces (U49/U71)", () => {
  it("keeps the default registry clean and refuses unsupported modes", () => {
    for (const registry of [defaultRegistry, createAiRegistry(), createAiRegistry({ aiMode: "off" })]) {
      expect(registry.has("ConversationThread")).toBe(false);
      expect(registry.has("ApprovalDiff")).toBe(false);
    }
    expect(createAiRegistry(JSON.parse('{"aiMode":"invalid"}')).has("SourceCitations")).toBe(false);
    expect(createAiRegistry({ aiMode: "mission", audience: "portal" }).has("ApprovalDiff")).toBe(false);
    const { container } = render(<ConversationThread messages={[{ ...assistant, sources: [source] }]} />);
    expect(screen.getByRole("status")).toHaveTextContent("turned off");
    expect(container).not.toHaveTextContent(assistant.content);
  });

  it("only registers mission widgets for internal mission mode with explicit parity fallbacks", () => {
    const internal = createAiRegistry({ aiMode: "mission", audience: "internal" });
    const portal = createAiRegistry({ aiMode: "assist", audience: "portal" });
    const publicRegistry = createAiRegistry({ aiMode: "assist" });
    for (const type of ["SourceCitations", "ConversationThread", "ApprovalDiff", "MissionTimeline"]) {
      const missionOnly = type === "ApprovalDiff" || type === "MissionTimeline";
      expect(defaultRegistry.has(type)).toBe(false);
      expect(portal.has(type)).toBe(!missionOnly);
      expect(publicRegistry.has(type)).toBe(!missionOnly);
      const manifest = internal.get(type);
      expect(manifest?.acceptsChildren).toBe(false);
      expect(manifest?.propSchema).toHaveProperty("type", "object");
      for (const target of ["android", "flutter", "rust"] as const) {
        expect(manifest?.parity?.[target]).toEqual({ supported: false, fallback: "unavailable" });
      }
    }
  });

  it("binds host audience and permissions independently of document props", () => {
    const registry = createAiRegistry({ aiMode: "assist" });
    const doc: UIDLDocument = {
      version: "1.0", name: "Answer", id: "answer",
      state: { refs: [source, restricted] },
      root: { type: "SourceCitations", id: "references", props: {
        sources: { $bind: "state.refs" }, audience: "internal", aiMode: "mission", is: "custom-probe",
      } },
    };
    expect(DocumentSchema.safeParse(doc).success).toBe(true);
    const knownComponents = new Set(registry.list().map((item) => item.type));
    expect(validateUidlSemantic(doc, { strictComponents: true, knownComponents }).issues).toEqual([]);
    const { container } = render(<UIDocumentRenderer document={doc} registry={registry} locale="id-ID" />);
    expect(screen.getByRole("heading", { name: "Sumber" })).toBeVisible();
    expect(screen.getByText("Guide")).toBeVisible();
    for (const text of [restricted.id, restricted.title, "custom-probe"]) expect(container.innerHTML).not.toContain(text);
  });

  it("holds answers derived from a revoked, missing or inaccessible source", () => {
    const { container } = render(
      <ConversationThread aiMode="assist" messages={[
        { ...assistant, sources: [{ ...source, revoked: true }] },
        { ...assistant, id: "b", sources: [source, restricted] },
        { ...assistant, id: "c", audience: "portal", sources: [source] },
        { ...assistant, id: "d" },
        { ...assistant, id: "e", role: "system", sources: [source] },
      ]} />,
    );
    expect(container).not.toHaveTextContent(assistant.content);
    expect(container).not.toHaveTextContent(source.title);
    expect(container).not.toHaveTextContent(restricted.title);
  });

  it("holds stale data while loading or on error and preserves public content for portal users", () => {
    const { rerender } = render(<SourceCitations sources={[source]} state="loading" />);
    expect(screen.getByRole("status")).toBeVisible();
    expect(screen.queryByText(source.title)).toBeNull();
    rerender(<SourceCitations sources={[source]} state="error" />);
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.queryByText(source.title)).toBeNull();
    rerender(<SourceCitations sources={[source, { ...restricted, audience: "portal" }]} audience="portal" />);
    expect(screen.getByText(source.title)).toBeVisible();
    expect(screen.getByText(restricted.title)).toBeVisible();
  });

  it("never gives document handlers control over human approval", () => {
    const registry = createAiRegistry({ aiMode: "mission", audience: "internal" });
    const doc: UIDLDocument = {
      version: "1.0", name: "Diff", id: "diff",
      root: { type: "ApprovalDiff", id: "changes", props: {
        entries: [{ field: "description", before: "a", after: "b" }], readOnly: false,
      }, events: { onApprove: [{ setState: { path: "approved", value: true } }] } },
    };
    render(<UIDocumentRenderer document={doc} registry={registry} />);
    expect(screen.getByText("description")).toBeVisible();
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
  });

  it("requires fresh evidence for a decision and hides a withdrawn proposal on rerender", () => {
    const onApprove = vi.fn();
    const proposal = {
      entries: [{ field: "quantity", before: 1, after: 5 }], onApprove, readOnly: false,
    };
    const { rerender } = render(<ApprovalDiff {...proposal} />);
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
    rerender(<ApprovalDiff {...proposal} sources={[source]} />);
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
    expect(screen.getByText(source.title)).toBeVisible();
    rerender(<ApprovalDiff {...proposal} sources={[{ ...source, revoked: true }]} />);
    expect(screen.queryByText("quantity")).toBeNull();
    expect(screen.queryByText(source.title)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("alert")).toBeVisible();
    expect(onApprove).not.toHaveBeenCalled();
  });

  it("rejects malformed bound values and refuses approval without a complete proposal", () => {
    const onApprove = vi.fn();
    const { rerender } = render(<ApprovalDiff entries={[]} readOnly={false} onApprove={onApprove} />);
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
    rerender(<ApprovalDiff entries={JSON.parse('[{"field":"x","before":{},"after":1}]')} onApprove={onApprove} />);
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<MissionTimeline steps={JSON.parse('[{"title":"Untrusted","stepKind":"unknown"}]')} />);
    expect(screen.getByRole("alert")).not.toHaveTextContent("Untrusted");
    expect(onApprove).not.toHaveBeenCalled();
  });
});
