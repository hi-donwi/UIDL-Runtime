import { describe, expect, it } from "vitest";
import {
  SITE_MANIFEST_VERSION,
  buildRouteSeoMetadata,
  detectRouteCollisions,
  resolveRouteCacheControl,
  validateManifestRevision,
  validateSiteManifest,
  validateSiteSet,
  type SiteManifest,
  type SiteManifestAuthorizedBindings,
} from "../../index";

const BASE_EDITOR: SiteManifest["editor"] = {
  nodeSchemaVersion: "1",
  controlledDocument: true,
  externalRevision: true,
};

function makeMultiPageManifest(overrides?: Partial<SiteManifest>): SiteManifest {
  return {
    manifestVersion: SITE_MANIFEST_VERSION,
    siteId: "corp-site",
    workspaceId: "ws-acme",
    generation: 3,
    defaultLocale: "id",
    routes: [
      {
        path: "/",
        kind: "page",
        audience: { actorKinds: ["guest", "portal_user"], tiers: [], roles: [], permissions: [] },
        layout: "marketing-shell",
        viewContext: { layout: "marketing-shell", surface: "public" },
        sections: [{ type: "hero", seo: { title: "Beranda" } }],
        cache: "public",
      },
      {
        path: "/produk",
        kind: "page",
        audience: { actorKinds: ["guest", "portal_user"], tiers: [], roles: [], permissions: [] },
        layout: "catalog-grid",
        viewContext: { layout: "catalog-grid", surface: "public" },
        sections: [
          {
            type: "list",
            binding: { view: "catalog_public", query: "list_products", columns: ["slug", "title", "price"] },
          },
        ],
        cache: "public",
      },
      {
        path: "/produk/:slug",
        kind: "detail",
        audience: { actorKinds: ["guest", "portal_user"], tiers: [], roles: [], permissions: [] },
        layout: "catalog-detail",
        viewContext: { layout: "catalog-detail", surface: "public" },
        sections: [
          {
            type: "detail",
            binding: { view: "catalog_public", query: "product_by_slug", columns: ["slug", "title", "price"] },
          },
        ],
        cache: "public",
      },
      {
        path: "/masuk",
        kind: "auth",
        audience: { actorKinds: ["guest"], tiers: [], roles: [], permissions: [] },
        layout: "auth-card",
        viewContext: { layout: "auth-card", surface: "auth" },
        sections: [{ type: "form" }],
        cache: "no-store",
      },
      {
        path: "/portal/pesanan",
        kind: "portal",
        audience: { actorKinds: ["portal_user"], tiers: [], roles: ["buyer"], permissions: ["orders.read"] },
        layout: "portal-shell",
        viewContext: { layout: "portal-shell", surface: "portal" },
        sections: [
          {
            type: "list",
            binding: { view: "portal_orders", query: "orders_by_actor", columns: ["order_no", "total", "cost_price"] },
          },
        ],
        cache: "no-store",
      },
    ],
    navigation: [
      {
        id: "public-nav",
        label: { id: "Utama", en: "Main" },
        items: [
          { id: "nav-home", label: { id: "Beranda", en: "Home" }, path: "/" },
          { id: "nav-products", label: { id: "Produk", en: "Products" }, path: "/produk" },
          { id: "nav-login", label: { id: "Masuk", en: "Sign In" }, path: "/masuk" },
        ],
      },
      {
        id: "portal-nav",
        label: { id: "Portal", en: "Portal" },
        audience: { actorKinds: ["portal_user"], tiers: [], roles: [], permissions: [] },
        items: [
          { id: "nav-orders", label: { id: "Pesanan", en: "Orders" }, path: "/portal/pesanan" },
        ],
      },
    ],
    hostCapabilities: { commands: ["inquiry.submit", "order.create"] },
    editor: BASE_EDITOR,
    ...overrides,
  };
}

function makeCampaignSite(overrides?: Partial<SiteManifest>): SiteManifest {
  return {
    manifestVersion: SITE_MANIFEST_VERSION,
    siteId: "campaign-ramadan",
    workspaceId: "ws-acme",
    generation: 1,
    defaultLocale: "id",
    routes: [
      {
        path: "/",
        kind: "page",
        audience: { actorKinds: ["guest"], tiers: [], roles: [], permissions: [] },
        layout: "campaign-hero",
        viewContext: { layout: "campaign-hero", surface: "public" },
        sections: [{ type: "hero" }, { type: "pricing" }],
        cache: "public",
      },
    ],
    hostCapabilities: { commands: [] },
    editor: BASE_EDITOR,
    ...overrides,
  };
}

const AUTHORIZED_BINDINGS: SiteManifestAuthorizedBindings = {
  byAudience: {
    guest: {
      views: ["catalog_public"],
      queries: ["list_products", "product_by_slug"],
      columns: { catalog_public: ["slug", "title", "price"] },
      privateColumns: ["cost_price", "internal_note"],
    },
    portal_user: {
      views: ["catalog_public", "portal_orders"],
      queries: ["list_products", "product_by_slug", "orders_by_actor"],
    },
  },
};

describe("SiteManifest multi-page schema & validation (U47/U65)", () => {
  it("accepts a valid multi-page public + private portal manifest with navigation and viewContext", () => {
    const manifest = makeMultiPageManifest();
    const result = validateSiteManifest(manifest, {
      allowedCommands: ["inquiry.submit", "order.create"],
      authorizedBindings: AUTHORIZED_BINDINGS,
    });
    expect(result.ok).toBe(true);
    expect(resolveRouteCacheControl(manifest.routes[0]!)).toContain("public");
    expect(resolveRouteCacheControl(manifest.routes[4]!)).toBe("no-store");
    expect(buildRouteSeoMetadata(manifest.routes[4]!).robots).toBe("noindex, nofollow");
  });

  it("rejects unknown manifestVersion", () => {
    const result = validateSiteManifest({ ...makeMultiPageManifest(), manifestVersion: "9.9" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((i) => i.code === "unsupported_manifest_version")).toBe(true);
    }
  });

  it("detects dynamic param collisions, wildcard overlaps, duplicate params, and trailing-slash duplicates", () => {
    const base = makeMultiPageManifest();
    const dynamicConflict = validateSiteManifest({
      ...base,
      routes: [
        ...base.routes,
        { ...base.routes[2]!, path: "/produk/:id" },
      ],
    });
    expect(dynamicConflict.ok).toBe(false);
    if (!dynamicConflict.ok) {
      expect(dynamicConflict.issues.some((i) => i.code === "route_pattern_collision")).toBe(true);
    }

    const trailingSlash = validateSiteManifest({
      ...base,
      routes: [...base.routes, { ...base.routes[1]!, path: "/produk/" }],
    });
    expect(trailingSlash.ok).toBe(false);
    if (!trailingSlash.ok) {
      expect(trailingSlash.issues.some((i) => i.code === "duplicate_route_path")).toBe(true);
    }

    expect(detectRouteCollisions([{ path: "/files/*" }, { path: "/files/:name" }])).toHaveLength(1);
    expect(detectRouteCollisions([{ path: "/orgs/:id/items/:id" }])).toHaveLength(1);
    expect(detectRouteCollisions([{ path: "/produk" }, { path: "/produk/:slug" }, { path: "/produk/featured" }])).toHaveLength(0);
  });

  it("rejects dangling navigation links, unsafe navigation URLs, duplicate nav IDs, and markup labels", () => {
    const base = makeMultiPageManifest();
    const dangling = validateSiteManifest({
      ...base,
      navigation: [
        { id: "main", label: { id: "Utama", en: "Main" }, items: [{ id: "bad", label: { id: "X", en: "X" }, path: "/missing" }] },
      ],
    });
    expect(dangling.ok).toBe(false);
    if (!dangling.ok) expect(dangling.issues.some((i) => i.code === "dangling_navigation_link")).toBe(true);

    for (const badUrl of ["javascript:alert(1)", "data:text/html,<script>", "vbscript:x", "https://evil.example/x"]) {
      const unsafe = validateSiteManifest({
        ...base,
        navigation: [
          { id: "main", label: { id: "Utama", en: "Main" }, items: [{ id: "u", label: { id: "X", en: "X" }, path: badUrl }] },
        ],
      });
      expect(unsafe.ok, badUrl).toBe(false);
      if (!unsafe.ok) expect(unsafe.issues.some((i) => i.code === "unsafe_navigation_url"), badUrl).toBe(true);
    }

    const dupId = validateSiteManifest({
      ...base,
      navigation: [
        {
          id: "main",
          label: { id: "Utama", en: "Main" },
          items: [
            { id: "dup", label: { id: "A", en: "A" }, path: "/" },
            { id: "dup", label: { id: "B", en: "B" }, path: "/produk" },
          ],
        },
      ],
    });
    expect(dupId.ok).toBe(false);
    if (!dupId.ok) expect(dupId.issues.some((i) => i.code === "duplicate_navigation_id")).toBe(true);

    const xssLabel = validateSiteManifest({
      ...base,
      navigation: [
        { id: "main", label: { id: "<script>alert(1)</script>", en: "Main" }, items: [] },
      ],
    });
    expect(xssLabel.ok).toBe(false);
    if (!xssLabel.ok) expect(xssLabel.issues.some((i) => i.code === "unsafe_markup_or_script")).toBe(true);
  });

  it("enforces viewContext surface compatibility with route kind, path, and cache", () => {
    const base = makeMultiPageManifest();
    const authAsPublic = validateSiteManifest({
      ...base,
      routes: base.routes.map((r) =>
        r.kind === "auth" ? { ...r, viewContext: { layout: "auth-card", surface: "public" as const } } : r,
      ),
    });
    expect(authAsPublic.ok).toBe(false);
    if (!authAsPublic.ok) expect(authAsPublic.issues.some((i) => i.code === "invalid_view_context_surface")).toBe(true);

    const portalSurfacePublicCache = validateSiteManifest({
      ...base,
      routes: [
        {
          ...base.routes[0]!,
          path: "/dashboard-preview",
          kind: "page",
          viewContext: { layout: "portal-shell", surface: "portal" },
          cache: "public",
        },
      ],
      navigation: [],
    });
    expect(portalSurfacePublicCache.ok).toBe(false);
    if (!portalSurfacePublicCache.ok) {
      expect(portalSurfacePublicCache.issues.some((i) => i.code === "private_route_public_cache")).toBe(true);
    }
    expect(resolveRouteCacheControl({ ...base.routes[0]!, viewContext: { layout: "x", surface: "portal" } })).toBe("no-store");
  });

  it("rejects unauthorized Kerangka views/queries and private columns per audience", () => {
    const base = makeMultiPageManifest();
    const guestSeesPortalView = validateSiteManifest(
      {
        ...base,
        routes: base.routes.map((r) =>
          r.path === "/produk"
            ? { ...r, sections: [{ type: "list", binding: { view: "portal_orders", query: "orders_by_actor" } }] }
            : r,
        ),
      },
      { authorizedBindings: AUTHORIZED_BINDINGS },
    );
    expect(guestSeesPortalView.ok).toBe(false);
    if (!guestSeesPortalView.ok) {
      expect(guestSeesPortalView.issues.some((i) => i.code === "unauthorized_binding")).toBe(true);
    }

    const privateColLeak = validateSiteManifest(
      {
        ...base,
        routes: base.routes.map((r) =>
          r.path === "/produk"
            ? { ...r, sections: [{ type: "list", binding: { view: "catalog_public", columns: ["slug", "cost_price"] } }] }
            : r,
        ),
      },
      { authorizedBindings: AUTHORIZED_BINDINGS },
    );
    expect(privateColLeak.ok).toBe(false);
    if (!privateColLeak.ok) {
      expect(privateColLeak.issues.some((i) => i.code === "private_column_exposed")).toBe(true);
    }

    const unknownCol = validateSiteManifest(
      {
        ...base,
        routes: base.routes.map((r) =>
          r.path === "/produk"
            ? { ...r, sections: [{ type: "list", binding: { view: "catalog_public", columns: ["slug", "supplier_margin"] } }] }
            : r,
        ),
      },
      { authorizedBindings: AUTHORIZED_BINDINGS },
    );
    expect(unknownCol.ok).toBe(false);
    if (!unknownCol.ok) {
      expect(unknownCol.issues.some((i) => i.code === "unauthorized_binding")).toBe(true);
    }

    const unknownAudience = validateSiteManifest(
      {
        ...base,
        routes: base.routes.map((r) =>
          r.path === "/produk"
            ? { ...r, audience: { ...r.audience, actorKinds: ["anonymous_bot"] } }
            : r,
        ),
      },
      { authorizedBindings: AUTHORIZED_BINDINGS },
    );
    expect(unknownAudience.ok).toBe(false);
  });

  it("rejects unknown sections and unregistered commands", () => {
    const base = makeMultiPageManifest();
    const badSection = validateSiteManifest({
      ...base,
      routes: base.routes.map((r, i) => (i === 0 ? { ...r, sections: [{ type: "raw-script" }] } : r)),
    });
    expect(badSection.ok).toBe(false);
    if (!badSection.ok) expect(badSection.issues.some((i) => i.code === "unregistered_section_type")).toBe(true);

    const badCommand = validateSiteManifest(base, { allowedCommands: ["inquiry.submit"] });
    expect(badCommand.ok).toBe(false);
    if (!badCommand.ok) expect(badCommand.issues.some((i) => i.code === "unregistered_command")).toBe(true);
  });
});

describe("validateManifestRevision (U47/U65)", () => {
  it("accepts a forward additive revision and rejects stale/regressed generations", () => {
    const v3 = makeMultiPageManifest({ generation: 3 });
    const v4 = makeMultiPageManifest({ generation: 4 });
    const forward = validateManifestRevision(v3, v4);
    expect(forward.ok).toBe(true);
    if (forward.ok) expect(forward.isRollback).toBe(false);

    const stale = validateManifestRevision(v4, v3);
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.issues.some((i) => i.code === "stale_generation")).toBe(true);

    const rollback = validateManifestRevision(v4, v3, { allowRollback: true });
    expect(rollback.ok).toBe(true);
    if (rollback.ok) expect(rollback.isRollback).toBe(true);
  });

  it("rejects siteId mismatch, route removal, and route kind change unless allowed", () => {
    const v3 = makeMultiPageManifest({ generation: 3 });
    const wrongSite = validateManifestRevision(v3, makeMultiPageManifest({ generation: 4, siteId: "other-site" }));
    expect(wrongSite.ok).toBe(false);
    if (!wrongSite.ok) expect(wrongSite.issues.some((i) => i.code === "site_id_mismatch")).toBe(true);

    const removed = makeMultiPageManifest({
      generation: 4,
      routes: v3.routes.filter((r) => r.path !== "/produk/:slug"),
    });
    const removedRes = validateManifestRevision(v3, removed);
    expect(removedRes.ok).toBe(false);
    if (!removedRes.ok) expect(removedRes.issues.some((i) => i.code === "breaking_route_removed")).toBe(true);
    expect(validateManifestRevision(v3, removed, { allowBreakingChanges: true }).ok).toBe(true);

    const kindChanged = makeMultiPageManifest({
      generation: 4,
      routes: v3.routes.map((r) =>
        r.path === "/produk" ? { ...r, kind: "portal" as const, cache: "no-store" as const, viewContext: { layout: "portal-shell", surface: "portal" as const } } : r,
      ),
    });
    const kindRes = validateManifestRevision(v3, kindChanged);
    expect(kindRes.ok).toBe(false);
    if (!kindRes.ok) expect(kindRes.issues.some((i) => i.code === "breaking_route_kind_changed")).toBe(true);
  });
});

describe("validateSiteSet (U65)", () => {
  it("accepts two distinct sites sharing a workspace on separate hosts or disjoint namespaces", () => {
    const corp = makeMultiPageManifest();
    const campaign = makeCampaignSite();

    expect(
      validateSiteSet([
        { manifest: corp, hostnames: ["acme.example.org"], routeNamespace: "/" },
        { manifest: campaign, hostnames: ["promo.example.org"], routeNamespace: "/" },
      ]).ok,
    ).toBe(true);

    expect(
      validateSiteSet([
        { manifest: corp, hostnames: ["acme.example.org"], routeNamespace: "/corp" },
        { manifest: campaign, hostnames: ["acme.example.org"], routeNamespace: "/campaign" },
      ]).ok,
    ).toBe(true);
  });

  it("rejects empty set, duplicate siteId, duplicate hostname, namespace overlap, and workspace mismatch", () => {
    const corp = makeMultiPageManifest();
    const campaign = makeCampaignSite();

    expect(validateSiteSet([]).ok).toBe(false);

    const dupSite = validateSiteSet([
      { manifest: corp, hostnames: ["a.example.org"] },
      { manifest: makeCampaignSite({ siteId: corp.siteId }), hostnames: ["b.example.org"] },
    ]);
    expect(dupSite.ok).toBe(false);
    if (!dupSite.ok) expect(dupSite.issues.some((i) => i.code === "duplicate_site_id")).toBe(true);

    const dupHost = validateSiteSet([
      { manifest: corp, hostnames: ["acme.example.org"] },
      { manifest: campaign, hostnames: ["ACME.EXAMPLE.ORG."] },
    ]);
    expect(dupHost.ok).toBe(false);
    if (!dupHost.ok) expect(dupHost.issues.some((i) => i.code === "duplicate_hostname")).toBe(true);

    const overlapNs = validateSiteSet([
      { manifest: corp, hostnames: ["acme.example.org"], routeNamespace: "/shop" },
      { manifest: campaign, hostnames: ["acme.example.org"], routeNamespace: "/shop/promo" },
    ]);
    expect(overlapNs.ok).toBe(false);
    if (!overlapNs.ok) expect(overlapNs.issues.some((i) => i.code === "route_namespace_collision")).toBe(true);

    const wrongWs = validateSiteSet([
      { manifest: corp, hostnames: ["a.example.org"] },
      { manifest: makeCampaignSite({ workspaceId: "ws-other" }), hostnames: ["b.example.org"] },
    ]);
    expect(wrongWs.ok).toBe(false);
    if (!wrongWs.ok) expect(wrongWs.issues.some((i) => i.code === "workspace_id_mismatch")).toBe(true);

    const badHost = validateSiteSet([{ manifest: corp, hostnames: ["https://acme.example.org"] }]);
    expect(badHost.ok).toBe(false);
    if (!badHost.ok) expect(badHost.issues.some((i) => i.code === "invalid_hostname")).toBe(true);
  });
});
