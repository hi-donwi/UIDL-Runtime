import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UIDLDocument, UIDLNode } from "@uidl-runtime/core";
import { buildClasses, scratchDirectory, stylesheetSource } from "~/test/shippedStylesheet";
import { unappliedStyle } from "~/test/unappliedStyle";
import { unreadProps } from "~/test/unreadProps";
import * as printFormats from "../printFormats";

/** Each print format once, built for a record that its builder holds. */
const FORMATS: Array<[string, (id: string) => UIDLDocument | undefined, string]> = [
  ["tax invoice", printFormats.buildTaxInvoicePrintDocument, "SINV-2027-00001"],
  ["delivery note", printFormats.buildDeliveryNotePrintDocument, "DN-2027-00001"],
  ["purchase order", printFormats.buildPurchaseOrderPrintDocument, "PO-2027-00031"],
  ["certificate of analysis", printFormats.buildCertificateOfAnalysisPrintDocument, "DHR-2027-B091"],
  ["medical prescription", printFormats.buildMedicalPrescriptionPrintDocument, "RM-2027-0412"],
  ["akad murabahah", printFormats.buildAkadMurabahahPrintDocument, "MRB-2027-0104"],
  ["packing slip", printFormats.buildPackingSlipPrintDocument, "ORD-SHP-99210"],
  ["POS receipt", printFormats.buildPosReceiptPrintDocument, "POS-2027-001"],
  ["tuition invoice", printFormats.buildTuitionInvoicePrintDocument, "NIS-2027-0104"],
  ["work order", printFormats.buildWorkOrderPrintDocument, "WO-2027-001"],
  ["roasting profile", printFormats.buildRoastingProfilePrintDocument, "ROAST-2027-001"],
  ["BAST", printFormats.buildBastPrintDocument, "BAST-2027-001"],
  ["commercial quotation", printFormats.buildCommercialQuotationPrintDocument, "QUO-2027-001"],
  ["SLA incident report", printFormats.buildSlaIncidentReportPrintDocument, "TICK-2027-001"],
];

let work = "";
let shippedClasses = new Set<string>();

beforeAll(() => {
  work = scratchDirectory("print-formats-");
  shippedClasses = buildClasses(stylesheetSource, join(work, "style.css"));
}, 180_000);

afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true });
});

describe.each(FORMATS)("the %s print format", (_name, build, id) => {
  it("uses only style that the runtime applies", () => {
    const document = build(id);
    expect(document).toBeDefined();
    const definitions = Object.values(document!.definitions ?? {}) as UIDLNode[];
    expect(unappliedStyle([document!.root, ...definitions], shippedClasses)).toEqual([]);
  });

  it("gives each widget only props that it reads", () => {
    expect(unreadProps([build(id)!.root])).toEqual([]);
  });

  it("names the text colour of the page together with its background", () => {
    // Text with no colour of its own inherits the host's, so a page that takes its background
    // from the theme has to take its text colour from there too.
    expect(build(id)!.root.style).toMatchObject({
      background: "{primitives.color.background}",
      color: "{primitives.color.text-primary}",
    });
  });
});
