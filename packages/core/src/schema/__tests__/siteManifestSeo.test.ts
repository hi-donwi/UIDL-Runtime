import { describe, expect, it } from "vitest";
import {
  buildRobotsTxt,
  buildRouteSeoMetadata,
  buildSitemapXml,
  listSitemapUrls,
  renderRouteSeo,
  renderSeoHeadHtml,
} from "../../compiler";
import {
  SITE_MANIFEST_VERSION,
  validateSiteManifest,
  type SiteManifest,
  type SiteManifestRoute,
  type SiteManifestSeo,
} from "../siteManifest";

const ORIGIN = "https://www.example.org";
const GUEST = { actorKinds: ["guest"], tiers: [], roles: [], permissions: [] };
const BREAKOUT = '</script><script>alert(1)</script>"><meta http-equiv="refresh">';

function makeRoute(path: string, seo?: SiteManifestSeo, overrides?: Partial<SiteManifestRoute>): SiteManifestRoute {
  return { path, kind: "page", audience: GUEST, layout: "public", sections: [{ type: "cms", seo }], cache: "public", ...overrides };
}

function makeManifest(routes: SiteManifestRoute[]): SiteManifest {
  return {
    manifestVersion: SITE_MANIFEST_VERSION,
    siteId: "site",
    workspaceId: "ws",
    generation: 1,
    defaultLocale: "id",
    routes,
    hostCapabilities: { commands: [] },
    editor: { nodeSchemaVersion: "1", controlledDocument: true, externalRevision: true },
  };
}

const organization = { "@context": "https://schema.org", "@type": "Organization", name: "Contoh" };

describe("route SEO metadata (U48)", () => {
  const route = makeRoute("/tentang", {
    title: "Tentang",
    description: "Profil usaha",
    locales: { en: { title: "About", description: "Company profile" } },
    og: { image: "/media/cover.png", type: "article" },
    jsonLd: [organization],
  });

  it("renders localized title, canonical, og tags, and JSON-LD for a public page", () => {
    const result = renderRouteSeo(route, { origin: ORIGIN, path: "/tentang", locale: "en" });
    expect(result.indexable).toBe(true);
    expect(result.headers).toEqual({ "Cache-Control": "public, max-age=60, s-maxage=300" });
    expect(result.headHtml.split("\n")).toEqual([
      "<title>About</title>",
      '<meta name="description" content="Company profile">',
      '<meta name="robots" content="index, follow">',
      `<link rel="canonical" href="${ORIGIN}/tentang">`,
      '<meta property="og:type" content="article">',
      '<meta property="og:title" content="About">',
      '<meta property="og:description" content="Company profile">',
      `<meta property="og:url" content="${ORIGIN}/tentang">`,
      `<meta property="og:image" content="${ORIGIN}/media/cover.png">`,
      '<meta property="og:locale" content="en_US">',
      '<meta name="twitter:card" content="summary_large_image">',
      `<script type="application/ld+json">${JSON.stringify(organization)}</script>`,
    ]);
    expect(buildRouteSeoMetadata(route, { locale: "id" }).title).toBe("Tentang");
  });

  it("cannot be broken out of through title, description, or JSON-LD", () => {
    const html = renderRouteSeo(route, {
      origin: ORIGIN,
      content: {
        title: BREAKOUT,
        description: 'Say "hi" & \'bye\' " data-x="1',
        jsonLd: [{ "@context": "https://schema.org", "@type": "Product", name: BREAKOUT }],
      },
    }).headHtml;
    expect(html).toContain("<title>Tentang</title>");
    expect(html).toContain('content="Say &quot;hi&quot; &amp; &#39;bye&#39; &quot; data-x=&quot;1"');
    expect(html).not.toContain("<meta http-equiv");
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html.match(/<\/script>/g)).toHaveLength(1);
  });

  it("escapes hand-built metadata that never passed the sanitizers", () => {
    const html = renderSeoHeadHtml({ title: BREAKOUT, description: BREAKOUT, canonical: BREAKOUT, robots: BREAKOUT });
    expect(html).not.toContain("<script");
    expect(html).not.toContain('"><meta');
  });

  it("uses the concrete path and public content on a pattern route", () => {
    const detail = makeRoute("/produk/:slug", { title: "Produk", canonical: "/produk" }, { kind: "detail" });
    const meta = buildRouteSeoMetadata(detail, { origin: ORIGIN, path: "/produk/meja", content: { title: "Meja" } });
    expect(meta).toMatchObject({ title: "Meja", canonical: `${ORIGIN}/produk/meja` });
    expect(buildRouteSeoMetadata(detail, { path: "/produk/meja?token=abc" }).canonical).toBe("/produk");
  });

  it("drops JSON-LD with an unknown type or a private field", () => {
    const meta = buildRouteSeoMetadata(route, {
      content: {
        jsonLd: [
          { "@context": "https://schema.org", "@type": "Person", name: "x" },
          { "@context": "https://schema.org", "@type": "Product", offers: { cost_price: 10 } },
          { "@context": "https://schema.org", "@type": "Product", buyPrice: 10 },
          organization,
        ],
      },
      privateKeys: ["buyPrice"],
    });
    expect(meta.jsonLd).toEqual([organization]);
  });

  it.each<[string, SiteManifestRoute, string | undefined]>([
    ["a portal route", makeRoute("/portal/pesanan", { title: "Order 42", jsonLd: [organization] }, { kind: "portal", cache: "no-store" }), undefined],
    ["a form route", makeRoute("/kontak", { title: "Order 42" }, { kind: "form", cache: "no-store" }), undefined],
    ["a portal request on a catch-all", makeRoute("/:a/:b", { title: "Order 42" }), "/portal/pesanan"],
  ])("emits only noindex and no-store for %s", (_label, privateRoute, path) => {
    const result = renderRouteSeo(privateRoute, { origin: ORIGIN, path, content: { title: "Order 42" } });
    expect(result).toEqual({
      indexable: false,
      metadata: { robots: "noindex, nofollow" },
      headHtml: '<meta name="robots" content="noindex, nofollow">',
      headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
    });
  });
});

describe("sitemap.xml and robots.txt (U48)", () => {
  const manifest = makeManifest([
    makeRoute("/"),
    makeRoute("/produk/:slug", undefined, { kind: "detail" }),
    makeRoute("/draf", { robots: "noindex" }),
    makeRoute("/lain", { canonical: "https://elsewhere.example/lain" }),
    makeRoute("/alias", { canonical: "/internal" }),
    makeRoute("/masuk", undefined, { kind: "auth", cache: "no-store" }),
    makeRoute("/internal", undefined, { audience: { ...GUEST, roles: ["admin"] }, cache: "no-store" }),
    makeRoute("/portal/pesanan", undefined, { kind: "portal", cache: "no-store" }),
  ]);
  const dynamicPaths = { "/produk/:slug": ["/produk/meja&kursi", "/produk/a/b", "/produk/:slug", "/produk/x?t=1", "/portal/x"] };

  it("lists only indexable, same-origin public URLs", () => {
    expect(listSitemapUrls(manifest, { origin: ORIGIN, dynamicPaths })).toEqual([`${ORIGIN}/`, `${ORIGIN}/produk/meja&kursi`]);
    const xml = buildSitemapXml(manifest, { origin: ORIGIN, dynamicPaths });
    expect(xml).toContain(`<loc>${ORIGIN}/produk/meja&amp;kursi</loc>`);
    expect(xml).not.toContain("portal");
    expect(xml).not.toContain("internal");
  });

  it("writes robots.txt without naming restricted routes", () => {
    const robots = buildRobotsTxt(manifest, { origin: `${ORIGIN}/ignored` });
    expect(robots).toContain("Disallow: /portal/\n");
    expect(robots).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
    expect(robots).not.toContain("internal");
    const closed = makeManifest([makeRoute("/portal", undefined, { kind: "portal", cache: "no-store" })]);
    expect(buildRobotsTxt(closed, { origin: ORIGIN })).toBe("User-agent: *\nDisallow: /\n");
  });

  it("refuses an unsafe origin or sitemap path", () => {
    expect(() => buildSitemapXml(manifest, { origin: "javascript:alert(1)" })).toThrow(TypeError);
    expect(() => buildRobotsTxt(manifest, { origin: "https://user:pw@example.org" })).toThrow(TypeError);
    expect(() => buildRobotsTxt(manifest, { origin: ORIGIN, sitemapPath: "/a\nDisallow: /" })).toThrow(TypeError);
  });
});

describe("manifest validation of the SEO block", () => {
  const codes = (seo: SiteManifestSeo, path = "/a") => {
    const result = validateSiteManifest(makeManifest([makeRoute(path, seo)]));
    return result.ok ? [] : result.issues.map((issue) => issue.code);
  };

  it("accepts the additive fields", () => {
    expect(codes({ locales: { id: { title: "A" } }, og: { image: "/a.png" }, jsonLd: [organization] })).toEqual([]);
  });

  it.each<[string, SiteManifestSeo, string]>([
    ["localized markup", { locales: { en: { title: BREAKOUT } } }, "unsafe_markup_or_script"],
    ["an unsafe image URL", { og: { image: "javascript:alert(1)" } }, "unsafe_canonical_url"],
    ["an unknown JSON-LD type", { jsonLd: [{ "@context": "https://schema.org", "@type": "Person" }] }, "invalid_json_ld"],
    ["JSON-LD markup", { jsonLd: [{ ...organization, name: BREAKOUT }] }, "unsafe_markup_or_script"],
    ["a private JSON-LD field", { jsonLd: [{ ...organization, margin: 1 }] }, "private_column_exposed"],
  ])("rejects %s", (_label, seo, code) => {
    expect(codes(seo)).toContain(code);
  });
});
