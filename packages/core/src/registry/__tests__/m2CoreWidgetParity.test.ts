import { createElement } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { UIDocumentRenderer } from "../../renderer/UIDocumentRenderer";
import { DocumentSchema } from "../../schemas/document";
import type { UIDLDocument } from "../../types";
import { validateUidlSemantic } from "../../validate/validateSemantic";
import { defaultRegistry } from "../registry";

const NEW_WIDGETS = [
  { type: "FileUpload", androidFallback: "list", flutterFallback: "list", rustFallback: "unavailable" },
  { type: "RichText", androidFallback: "text", flutterFallback: "text", rustFallback: "text" },
  { type: "CalendarView", androidFallback: "list", flutterFallback: "list", rustFallback: "list" },
] as const;

describe("M2-U-R04a core widget registry and parity declarations", () => {
  it.each(NEW_WIDGETS)(
    "registers $type with explicit android/flutter/rust parity fallback metadata",
    ({ type, androidFallback, flutterFallback, rustFallback }) => {
      const manifest = defaultRegistry.get(type);
      expect(manifest, `${type} manifest`).toBeDefined();
      expect(manifest!.acceptsChildren).toBe(false);
      expect(manifest!.parity).toBeDefined();
      expect(manifest!.parity!.android.fallback).toBe(androidFallback);
      expect(manifest!.parity!.flutter.fallback).toBe(flutterFallback);
      expect(manifest!.parity!.rust?.fallback).toBe(rustFallback);
      expect(typeof manifest!.parity!.android.supported).toBe("boolean");
      expect(typeof manifest!.parity!.flutter.supported).toBe("boolean");
    },
  );

  it("validates and renders a document using FileUpload, RichText, and CalendarView", () => {
    const doc: UIDLDocument = {
      version: "1.0",
      id: "m2-widgets-smoke",
      name: "M2 Widgets Smoke",
      root: {
        id: "root",
        type: "Column",
        children: [
          { id: "rt", type: "RichText", props: { value: "## Notes\n\nSafe [Link](https://example.com) and <script>alert(1)</script>" } },
          { id: "fu", type: "FileUpload", props: { label: "Docs", accept: [".pdf"], maxSizeBytes: 1024, files: [{ id: "1", name: "a.pdf", status: "quarantined" }] }, events: { onFileAction: [{ showSnackbar: { message: "Opened" } }] } },
          { id: "cv", type: "CalendarView", props: { title: "Agenda", events: [{ id: "e1", title: "Kickoff", start: "2026-12-30T09:00:00Z" }] } },
        ],
      },
    };

    expect(DocumentSchema.safeParse(doc).success).toBe(true);
    expect(validateUidlSemantic(doc, { strictComponents: true }).issues).toEqual([]);

    const { container } = render(createElement(UIDocumentRenderer, { document: doc }));
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Notes" })).toBeInTheDocument();
    expect(screen.getByText("Quarantined")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download" })).toBeDisabled();
    expect(screen.getByText("Kickoff")).toBeInTheDocument();
  });
});
