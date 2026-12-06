import type { UIDLDocument } from "@uidl-runtime/core";
import * as printFormats from "../printFormats";

/** Each print format once, with a record that its builder holds. */
export const PRINT_FORMATS: Array<[string, (id: string) => UIDLDocument | undefined, string]> = [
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
