import { describe, expect, it } from "vitest";
import { compileFormPage } from "../../compiler/form";
import type { FormPageMeta, HostCapabilities } from "../../compiler/types";
import { DocumentSchema } from "../../schemas/document";
import {
  DEFAULT_PRIVATE_CACHE_CONTROL,
  DEFAULT_PRIVATE_ROBOTS,
  buildRouteSeoMetadata,
  resolveRouteCacheControl,
  serializeSafeJsonLd,
} from "../siteManifestHeaders";
import { SITE_MANIFEST_VERSION, validateSiteManifest, type SiteManifest, type SiteManifestRoute } from "../siteManifest";

function makeRoute(overrides?: Partial<SiteManifestRoute>): SiteManifestRoute {
  return {
    path: "/catalog",
    kind: "page",
    audience: { actorKinds: ["guest"], tiers: [], roles: [], permissions: [] },
    layout: "public-catalog",
    sections: [
      {
        type: "list",
        binding: { view: "catalog_items_public", columns: ["slug", "title", "price"] },
        seo: {
          title: "Product Catalog",
          description: "Browse public catalog items.",
          canonical: "https://example.org/catalog",
          robots: "index, follow",
        },
      },
    ],
    cache: "public",
    ...overrides,
  };
}

describe("siteManifestHeaders (U47/U48/U63)", () => {
  it.each<[string, Partial<SiteManifestRoute>]>([
    ["auth kind even if tampered public", { path: "/login", kind: "auth", cache: "public" }],
    ["portal kind even if tampered public", { path: "/account", kind: "portal", cache: "public" }],
    ["form kind even if tampered public", { path: "/contact", kind: "form", cache: "public" }],
    ["/portal exact path", { path: "/portal", kind: "page", cache: "public" }],
    ["/portal/* subpath", { path: "/portal/orders", kind: "page", cache: "public" }],
    [
      "role-restricted page",
      { path: "/internal", kind: "page", cache: "public", audience: { actorKinds: ["guest"], tiers: [], roles: ["admin"], permissions: [] } },
    ],
    [
      "tier-restricted page",
      { path: "/pro", kind: "page", cache: "public", audience: { actorKinds: ["guest"], tiers: ["pro"], roles: [], permissions: [] } },
    ],
    [
      "permission-restricted page",
      { path: "/reports", kind: "page", cache: "public", audience: { actorKinds: ["guest"], tiers: [], roles: [], permissions: ["report.read"] } },
    ],
    ["explicit no-store cache", { path: "/catalog", kind: "page", cache: "no-store" }],
    [
      "non-guest actor kind",
      { path: "/members", kind: "page", cache: "public", audience: { actorKinds: ["portal_user"], tiers: [], roles: [], permissions: [] } },
    ],
  ])("fails closed for %s", (_label, overrides) => {
    const route = makeRoute(overrides);
    expect(resolveRouteCacheControl(route)).toBe(DEFAULT_PRIVATE_CACHE_CONTROL);
    expect(resolveRouteCacheControl(route, { privateDirective: "private, no-store" })).toBe("private, no-store");
    expect(buildRouteSeoMetadata(route, { defaultTitle: "Fallback", defaultDescription: "Secret" })).toEqual({
      robots: DEFAULT_PRIVATE_ROBOTS,
    });
  });

  it("returns public Cache-Control and sanitized SEO metadata for public guest routes", () => {
    const route = makeRoute({
      sections: [
        {
          type: "list",
          seo: { title: "  Public Catalog  ", description: "Explore items.", canonical: "/catalog" },
        },
      ],
    });
    expect(resolveRouteCacheControl(route)).toBe("public, max-age=60, s-maxage=300");
    expect(resolveRouteCacheControl(route, { maxAgeSeconds: 120, sMaxAgeSeconds: 600 })).toBe(
      "public, max-age=120, s-maxage=600",
    );
    expect(buildRouteSeoMetadata(route, { origin: "https://example.org", ogType: "article" })).toEqual({
      title: "Public Catalog",
      description: "Explore items.",
      canonical: "https://example.org/catalog",
      robots: "index, follow",
      og: {
        title: "Public Catalog",
        description: "Explore items.",
        url: "https://example.org/catalog",
        type: "article",
      },
    });
  });

  it("fails closed to no-store when public max-age options are invalid", () => {
    const route = makeRoute();
    expect(resolveRouteCacheControl(route, { maxAgeSeconds: -1 })).toBe("no-store");
    expect(resolveRouteCacheControl(route, { sMaxAgeSeconds: 1.5 })).toBe("no-store");
    expect(resolveRouteCacheControl(route, { maxAgeSeconds: Number.NaN })).toBe("no-store");
  });

  it.each([
    "javascript:alert(1)",
    "//evil.example/catalog",
    "https://example.org/item<script>alert(1)</script>",
    "https://user:pass@example.org/catalog",
  ])("drops unsafe canonical URL %s", (canonical) => {
    const route = makeRoute({
      sections: [{ type: "list", seo: { title: "Catalog", canonical } }],
    });
    const meta = buildRouteSeoMetadata(route, { origin: "https://example.org" });
    expect(meta.canonical).toBeUndefined();
    expect(meta.og?.url).toBeUndefined();
  });

  it("drops unsafe markup from title, description, and robots and ignores unsafe origin", () => {
    const route = makeRoute({
      sections: [
        {
          type: "list",
          seo: {
            title: "<script>alert(1)</script>Catalog",
            description: "Click <img src=x onerror=alert(1)>",
            canonical: "/catalog",
            robots: "index; <script>",
          },
        },
      ],
    });
    expect(buildRouteSeoMetadata(route, { origin: "javascript:alert(1)" })).toEqual({
      canonical: "/catalog",
      robots: "index, follow",
      og: { url: "/catalog", type: "website" },
    });
  });

  it("serializeSafeJsonLd neutralizes script breakouts and unicode line separators", () => {
    const payload = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: "</script><script>alert(1)</script>",
      note: "A & B < C > D\u2028Line2\u2029Line3",
      optional: undefined,
    };
    const serialized = serializeSafeJsonLd(payload);
    expect(serialized).not.toContain("</script");
    expect(serialized).not.toContain("<script");
    expect(serialized).not.toContain("<");
    expect(serialized).not.toContain(">");
    expect(serialized).not.toContain("&");
    expect(serialized).not.toContain("\u2028");
    expect(serialized).not.toContain("\u2029");
    expect(serialized).toContain("\\u2028");
    expect(serialized).toContain("\\u2029");
    expect(JSON.parse(serialized)).toEqual({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "</script><script>alert(1)</script>",
      note: "A & B < C > D\u2028Line2\u2029Line3",
    });
  });

  it("serializeSafeJsonLd rejects non-plain objects and non-JSON values", () => {
    expect(() => serializeSafeJsonLd(null as unknown as Record<string, unknown>)).toThrow(TypeError);
    expect(() => serializeSafeJsonLd([] as unknown as Record<string, unknown>)).toThrow(TypeError);
    expect(() => serializeSafeJsonLd(new Date() as unknown as Record<string, unknown>)).toThrow(TypeError);
    expect(() => serializeSafeJsonLd({ fn: () => 1 })).toThrow(TypeError);
    expect(() => serializeSafeJsonLd({ bad: Number.NaN })).toThrow(TypeError);
    expect(() => serializeSafeJsonLd({ bad: Number.POSITIVE_INFINITY })).toThrow(TypeError);
    expect(() => serializeSafeJsonLd({ list: [undefined] })).toThrow(TypeError);
    expect(() => serializeSafeJsonLd({ sym: Symbol("x") })).toThrow(TypeError);
    expect(() => serializeSafeJsonLd({ big: BigInt(1) })).toThrow(TypeError);
    const circular: Record<string, unknown> = { name: "loop" };
    circular.self = circular;
    expect(() => serializeSafeJsonLd(circular)).toThrow(TypeError);
  });

  it("aligns a validated SiteManifest form route with compileFormPage without leaking private metadata", () => {
    const manifest: SiteManifest = {
      manifestVersion: SITE_MANIFEST_VERSION,
      siteId: "site-public",
      workspaceId: "ws-public",
      generation: 1,
      defaultLocale: "en",
      routes: [
        makeRoute({
          path: "/contact",
          kind: "form",
          layout: "single-column",
          cache: "no-store",
          sections: [
            {
              type: "form",
              binding: { view: "public_inquiry_form", columns: ["name", "email"] },
              seo: { title: "Internal Contact Form", description: "Private draft note", robots: "index, follow" },
            },
          ],
        }),
      ],
      hostCapabilities: { commands: ["inquiry.submit"] },
      editor: { nodeSchemaVersion: "1", controlledDocument: true, externalRevision: true },
    };
    const validation = validateSiteManifest(manifest);
    expect(validation.ok).toBe(true);
    if (!validation.ok) return;

    const formRoute = validation.manifest.routes[0];
    expect(resolveRouteCacheControl(formRoute)).toBe("no-store");
    expect(buildRouteSeoMetadata(formRoute)).toEqual({ robots: "noindex, nofollow" });

    const formMeta: FormPageMeta = {
      name: "public_inquiry_form",
      label: { id: "Kontak", en: "Contact" },
      titleField: "name",
      fields: [
        { key: "name", label: { id: "Nama", en: "Name" }, widget: "TextField", required: true },
        { key: "email", label: { id: "Email", en: "Email" }, widget: "TextField", required: true },
      ],
    };
    const caps: HostCapabilities = { collections: ["public_inquiry_form"], commands: ["inquiry.submit"] };
    const doc = compileFormPage(formMeta, "new", { hostCapabilities: caps, uiPolicy: { lang: "en" } });
    expect(DocumentSchema.safeParse(doc).success).toBe(true);
    const serializedDoc = JSON.stringify(doc);
    expect(serializedDoc).not.toContain("Private draft note");
    expect(serializedDoc).not.toContain("Internal Contact Form");
    expect(serializedDoc).not.toContain("<script");
  });
});
