import { describe, expect, it } from "vitest";
import {
  SITE_MANIFEST_VERSION,
  SiteManifestSchema,
  isPublicGuestRoute,
  validateSiteManifest,
  type SiteManifest,
} from "../siteManifest";

function makeValidFormManifest(overrides?: Partial<SiteManifest>): SiteManifest {
  return {
    manifestVersion: SITE_MANIFEST_VERSION,
    siteId: "site-example",
    workspaceId: "ws-example",
    generation: 1,
    defaultLocale: "en",
    routes: [
      {
        path: "/contact",
        kind: "form",
        audience: { actorKinds: ["guest"], tiers: [], roles: [], permissions: [] },
        layout: "single-column",
        sections: [
          {
            type: "form",
            binding: { view: "public_inquiry_form", columns: ["name", "email", "message"] },
            visibility: "always",
            seo: {
              title: "Contact Us",
              description: "Send a public inquiry.",
              canonical: "https://example.org/contact",
              robots: "index, follow",
            },
          },
        ],
        cache: "no-store",
      },
    ],
    hostCapabilities: { commands: ["inquiry.submit"] },
    editor: {
      nodeSchemaVersion: "1",
      controlledDocument: true,
      externalRevision: true,
    },
    ...overrides,
  };
}

function makePublicCatalogManifest(columns: string[] = ["slug", "title", "price"]): SiteManifest {
  return {
    manifestVersion: SITE_MANIFEST_VERSION,
    siteId: "site-catalog",
    workspaceId: "ws-catalog",
    generation: 2,
    defaultLocale: "id",
    routes: [
      {
        path: "/products/:slug",
        kind: "detail",
        audience: { actorKinds: ["guest", "portal_user"], tiers: [], roles: [], permissions: [] },
        layout: "catalog-detail",
        sections: [
          {
            type: "detail",
            binding: { view: "catalog_item_public", query: "item_by_slug", columns },
          },
        ],
        cache: "public",
      },
    ],
    hostCapabilities: { commands: [] },
    editor: {
      nodeSchemaVersion: "1",
      controlledDocument: true,
      externalRevision: true,
    },
  };
}

describe("SiteManifest schema & validator (U08/U47/U63)", () => {
  it("accepts a valid public single-page form manifest with cache no-store", () => {
    const result = validateSiteManifest(makeValidFormManifest(), {
      allowedCommands: ["inquiry.submit"],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.manifestVersion).toBe("1.0");
      expect(result.manifest.routes[0]?.cache).toBe("no-store");
    }
    expect(SiteManifestSchema.safeParse(makePublicCatalogManifest()).success).toBe(true);
  });

  it("rejects an unknown manifestVersion", () => {
    const result = validateSiteManifest({ ...makeValidFormManifest(), manifestVersion: "2.0" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((i) => i.code === "unsupported_manifest_version")).toBe(true);
    }
  });

  it("rejects duplicate route paths including trailing-slash collisions", () => {
    const base = makeValidFormManifest();
    const manifest: SiteManifest = {
      ...base,
      routes: [
        { ...base.routes[0]!, path: "/about", kind: "page", cache: "public" },
        { ...base.routes[0]!, path: "/about/", kind: "page", cache: "public" },
      ],
    };
    const result = validateSiteManifest(manifest);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((i) => i.code === "duplicate_route_path")).toBe(true);
    }
  });

  it("rejects unsafe route paths and traversal attempts", () => {
    const base = makeValidFormManifest();
    for (const badPath of ["relative/path", "/../secret", "/a//b", "/javascript:alert(1)"]) {
      const result = validateSiteManifest({
        ...base,
        routes: [{ ...base.routes[0]!, path: badPath }],
      });
      expect(result.ok, badPath).toBe(false);
      if (!result.ok) {
        expect(result.issues.some((i) => i.code === "unsafe_route_path"), badPath).toBe(true);
      }
    }
  });

  it("enforces cache no-store on auth, portal, form, and /portal/* routes", () => {
    const base = makeValidFormManifest();
    const cases: Array<{ path: string; kind: SiteManifest["routes"][number]["kind"] }> = [
      { path: "/login", kind: "auth" },
      { path: "/orders", kind: "portal" },
      { path: "/contact", kind: "form" },
      { path: "/portal/invoices", kind: "page" },
    ];
    for (const entry of cases) {
      const result = validateSiteManifest({
        ...base,
        routes: [{ ...base.routes[0]!, path: entry.path, kind: entry.kind, cache: "public" }],
      });
      expect(result.ok, `${entry.kind}:${entry.path}`).toBe(false);
      if (!result.ok) {
        expect(result.issues.some((i) => i.code === "private_route_public_cache")).toBe(true);
      }
    }
  });

  it("rejects unregistered section types and supports explicit allowlists", () => {
    const base = makeValidFormManifest();
    const unknownSection = validateSiteManifest({
      ...base,
      routes: [{ ...base.routes[0]!, sections: [{ type: "raw-html-block" }] }],
    });
    expect(unknownSection.ok).toBe(false);
    if (!unknownSection.ok) {
      expect(unknownSection.issues.some((i) => i.code === "unregistered_section_type")).toBe(true);
    }

    const narrowed = validateSiteManifest(base, { allowedSectionTypes: ["hero"] });
    expect(narrowed.ok).toBe(false);
    if (!narrowed.ok) {
      expect(narrowed.issues.some((i) => i.code === "unregistered_section_type")).toBe(true);
    }

    const extended = validateSiteManifest(
      { ...base, routes: [{ ...base.routes[0]!, sections: [{ type: "faq-block" }] }] },
      { allowedSectionTypes: ["faq-block"] },
    );
    expect(extended.ok).toBe(true);
  });

  it("rejects unregistered hostCapabilities.commands when allowedCommands is supplied", () => {
    const result = validateSiteManifest(makeValidFormManifest(), { allowedCommands: [] });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((i) => i.code === "unregistered_command")).toBe(true);
    }
  });

  it("rejects raw HTML, script tags, and javascript URLs in SEO, visibility, and layout", () => {
    const base = makeValidFormManifest();
    const badLayout = validateSiteManifest({
      ...base,
      routes: [{ ...base.routes[0]!, layout: "<div onclick=alert(1)>" }],
    });
    const badVisibility = validateSiteManifest({
      ...base,
      routes: [{ ...base.routes[0]!, sections: [{ type: "form", visibility: "<script>evil()</script>" }] }],
    });
    const badSeoTitle = validateSiteManifest({
      ...base,
      routes: [{ ...base.routes[0]!, sections: [{ type: "form", seo: { title: "Hi <img src=x onerror=alert(1)>" } }] }],
    });
    const badCanonical = validateSiteManifest({
      ...base,
      routes: [{ ...base.routes[0]!, sections: [{ type: "form", seo: { canonical: "javascript:alert(1)" } }] }],
    });

    for (const res of [badLayout, badVisibility, badSeoTitle, badCanonical]) {
      expect(res.ok).toBe(false);
    }
    if (!badCanonical.ok) {
      expect(badCanonical.issues.some((i) => i.code === "unsafe_canonical_url")).toBe(true);
    }
  });

  it("identifies public guest routes and blocks private columns on them", () => {
    const publicCatalog = makePublicCatalogManifest(["slug", "title", "cost_price"]);
    expect(isPublicGuestRoute(publicCatalog.routes[0]!)).toBe(true);
    expect(isPublicGuestRoute(makeValidFormManifest().routes[0]!)).toBe(false);

    const leaked = validateSiteManifest(publicCatalog, {
      privateColumns: ["cost_price", "internal_note"],
    });
    expect(leaked.ok).toBe(false);
    if (!leaked.ok) {
      expect(leaked.issues.some((i) => i.code === "private_column_exposed")).toBe(true);
    }

    const portalSameColumn: SiteManifest = {
      ...publicCatalog,
      routes: [{ ...publicCatalog.routes[0]!, path: "/portal/items", kind: "portal", cache: "no-store" }],
    };
    expect(isPublicGuestRoute(portalSameColumn.routes[0]!)).toBe(false);
    expect(validateSiteManifest(portalSameColumn, { privateColumns: ["cost_price"] }).ok).toBe(true);
  });

  it("rejects unexpected extra fields on manifest objects", () => {
    const injected = { ...makeValidFormManifest(), rawHtml: "<script>alert(1)</script>" };
    expect(SiteManifestSchema.safeParse(injected).success).toBe(false);
  });
});
