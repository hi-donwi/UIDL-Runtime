import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UIDLNode } from "~/types";
import { buildClasses, scratchDirectory, stylesheetSource } from "~/test/shippedStylesheet";
import { undeclaredProps } from "~/test/undeclaredProps";
import { unappliedStyle } from "~/test/unappliedStyle";
import { GALLERY_SECTIONS, buildGalleryDocument } from "../galleryDocuments";

/**
 * The gallery shows what a JSON author gets from the widgets, so its documents keep to what a
 * host that copies one gets as well: the props the widgets take and the classes of
 * `uidl-runtime/style.css`, not those the application's own stylesheet adds.
 */

let work = "";
let shippedClasses = new Set<string>();

beforeAll(() => {
  work = scratchDirectory("gallery-styles-");
  shippedClasses = buildClasses(stylesheetSource, join(work, "style.css"));
}, 180_000);

afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true });
});

describe.each(GALLERY_SECTIONS.map((section) => [section.label, section.id] as const))("the gallery's %s", (_label, category) => {
  const document = buildGalleryDocument(category);
  const roots = [document.root, ...(Object.values(document.definitions ?? {}) as UIDLNode[])];

  it("passes only props its widgets declare", () => {
    expect(undeclaredProps(roots)).toEqual([]);
  });

  it("uses only style that the runtime applies", () => {
    expect(unappliedStyle(roots, shippedClasses)).toEqual([]);
  });
});
