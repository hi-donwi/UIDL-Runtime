/** Manifest validation rules for a section's SEO block. */
import { isSafeCanonicalUrl } from "./siteManifestConstants";
import { findJsonLdProblem, type JsonLdProblem } from "./siteManifestJsonLd";
import { checkUnsafeText, type PolicyFinding } from "./siteManifestPolicyChecks";
import type { SiteManifestSeo } from "./siteManifestSeoSchema";

const JSON_LD_CODES: Readonly<Record<JsonLdProblem["kind"], PolicyFinding["code"]>> = {
  invalid: "invalid_json_ld",
  private_key: "private_column_exposed",
  unsafe_markup: "unsafe_markup_or_script",
};

function checkUrl(findings: PolicyFinding[], value: string | undefined, pathSegments: Array<string | number>, label: string): void {
  if (value === undefined || isSafeCanonicalUrl(value)) return;
  findings.push({
    code: "unsafe_canonical_url",
    pathSegments,
    message: `${label} must be a safe relative path or http(s) URL without markup or scripts`,
  });
}

function checkLocales(findings: PolicyFinding[], locales: SiteManifestSeo["locales"], path: Array<string | number>): void {
  for (const locale of ["id", "en"] as const) {
    const text = locales?.[locale];
    checkUnsafeText(findings, text?.title, [...path, locale, "title"], "seo.title");
    checkUnsafeText(findings, text?.description, [...path, locale, "description"], "seo.description");
  }
}

export function checkSectionSeo(
  findings: PolicyFinding[],
  seo: SiteManifestSeo | undefined,
  seoPath: Array<string | number>,
  privateKeys?: readonly string[],
): void {
  if (!seo) return;
  checkUnsafeText(findings, seo.title, [...seoPath, "title"], "seo.title");
  checkUnsafeText(findings, seo.description, [...seoPath, "description"], "seo.description");
  checkUnsafeText(findings, seo.robots, [...seoPath, "robots"], "seo.robots");
  checkUrl(findings, seo.canonical, [...seoPath, "canonical"], "seo.canonical");
  checkUrl(findings, seo.og?.image, [...seoPath, "og", "image"], "seo.og.image");
  checkLocales(findings, seo.locales, [...seoPath, "locales"]);
  seo.jsonLd?.forEach((block, index) => {
    const problem = findJsonLdProblem(block, { privateKeys, rejectMarkup: true });
    if (!problem) return;
    findings.push({ code: JSON_LD_CODES[problem.kind], pathSegments: [...seoPath, "jsonLd", index], message: problem.message });
  });
}
