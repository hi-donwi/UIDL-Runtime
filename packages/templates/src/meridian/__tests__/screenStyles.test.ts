import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UIDLDocument, UIDLNode } from "@uidl-runtime/core";
import { buildClasses, scratchDirectory, stylesheetSource } from "~/test/shippedStylesheet";
import { undeclaredProps } from "~/test/undeclaredProps";
import { unappliedStyle } from "~/test/unappliedStyle";
import { companies, createConsoleDocument, resolveConsoleModuleRoute } from "../../console";
import { salesInvoices } from "../mockData";
import { getPageRegistryEntry, listDoctypes } from "../pages";
import { buildPosDocument } from "../pointOfSale";
import { buildChartOfAccountsDocument, buildDashboardDocument, getReportBuilder } from "../reports";
import * as settings from "../settingsAndMeta";

/**
 * The screens that the reference application builds in code, held to the same style as the
 * shipped JSON documents. The application's own stylesheet scans the sources and so has more
 * classes than `uidl-runtime/style.css`; these screens keep to the latter, as a host that
 * copies one would have only that.
 */

const REPORTS = ["BalanceSheet", "ProfitAndLoss", "TrialBalance", "GeneralLedger", "StockLedger", "StockBalance", "SalesInvoiceLedger", "POSShiftLedger", "Receivables", "Payables", "GSTR1", "GSTR2"];

type Screens = Array<[string, UIDLDocument | undefined]>;

function meridianScreens(): Screens {
  const screens: Screens = [
    ["dashboard", buildDashboardDocument()],
    ["chart of accounts", buildChartOfAccountsDocument()],
    ["point of sale", buildPosDocument()],
  ];
  for (const [name, build] of Object.entries(settings)) {
    if (/^build\w+Document$/.test(name)) screens.push([name, (build as () => UIDLDocument)()]);
  }
  for (const doctype of listDoctypes()) {
    const entry = getPageRegistryEntry(doctype)!;
    const list = entry.list();
    // An edit form opens a record that a row of the list names. The invoice list queries its
    // rows, so its record comes from the data.
    const rows = [...JSON.stringify(list).matchAll(/"\/meridian\/edit\/\w+\/(?!new")([^"]+)"/g)].map((row) => row[1]!);
    if (doctype === "SalesInvoice") rows.push(salesInvoices[0]!.id);
    const edit = rows.map((id) => entry.form(id)).find(Boolean);
    screens.push([`list ${doctype}`, list], [`new ${doctype}`, entry.form("new")], [`edit ${doctype}`, edit]);
  }
  for (const name of REPORTS) screens.push([`report ${name}`, getReportBuilder(name)?.()]);
  return screens;
}

function consoleScreens(): Screens {
  const screens: Screens = [];
  for (const company of companies) {
    const resolve = (path: string) => resolveConsoleModuleRoute(`/app/${company.id}/${path}`, { companies, editRecord: null })?.document;
    for (const [pageId, page] of Object.entries(company.pages)) screens.push([`${company.id} page ${pageId}`, createConsoleDocument(company, pageId, page) as UIDLDocument]);
    for (const module of company.modules ?? []) {
      if (module.workspace) screens.push([`${company.id} workspace ${module.name}`, resolve(module.name)]);
    }
    for (const doctype of [...(company.modules ?? []).flatMap((m) => m.doctypes ?? []), ...(company.doctypes ?? [])]) {
      screens.push(
        [`${company.id} list ${doctype.name}`, resolve(`list/${doctype.name}`)],
        [`${company.id} new ${doctype.name}`, resolve(`edit/${doctype.name}/new`)],
        [`${company.id} edit ${doctype.name}`, resolve(`edit/${doctype.name}/X-1`)],
      );
    }
    for (const report of [...(company.modules ?? []).flatMap((m) => m.reports ?? []), ...(company.reports ?? [])]) {
      screens.push([`${company.id} report ${report.name}`, resolve(`report/${report.name}`)]);
    }
  }
  return screens;
}

let work = "";
let shippedClasses = new Set<string>();

beforeAll(() => {
  work = scratchDirectory("screen-styles-");
  shippedClasses = buildClasses(stylesheetSource, join(work, "style.css"));
}, 180_000);

afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true });
});

describe.each([
  ["Meridian", meridianScreens, 120],
  ["industry console", consoleScreens, 150],
] as const)("the %s screens", (_name, build, atLeast) => {
  it("use only style that the runtime applies", () => {
    const screens = build().filter((screen): screen is [string, UIDLDocument] => screen[1] !== undefined);
    expect(screens.length).toBeGreaterThan(atLeast);
    // Each finding once, with the first screen that has it: a shared builder repeats it on many.
    const found = new Map<string, string>();
    for (const [screen, document] of screens) {
      const definitions = Object.values(document.definitions ?? {}) as UIDLNode[];
      for (const finding of unappliedStyle([document.root, ...definitions], shippedClasses)) {
        const what = finding.slice(finding.indexOf(": ") + 2);
        if (!found.has(what)) found.set(what, `${screen}, ${finding}`);
      }
    }
    expect([...found.values()]).toEqual([]);
  });

  it("pass only props their widgets declare", () => {
    const screens = build().filter((screen): screen is [string, UIDLDocument] => screen[1] !== undefined);
    const found = new Map<string, string>();
    for (const [screen, document] of screens) {
      const definitions = Object.values(document.definitions ?? {}) as UIDLNode[];
      for (const finding of undeclaredProps([document.root, ...definitions])) {
        const what = finding.slice(finding.indexOf(": ") + 2);
        if (!found.has(what)) found.set(what, `${screen}, ${finding}`);
      }
    }
    expect([...found.values()]).toEqual([]);
  });
});
