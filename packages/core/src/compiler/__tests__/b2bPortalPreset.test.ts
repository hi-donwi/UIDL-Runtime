import { describe, expect, it } from "vitest";
import { validateSiteManifest } from "../../schema/siteManifest";
import { resolveRouteCacheControl } from "../../schema/siteManifestHeaders";
import { DocumentSchema } from "../../schemas/document";
import type { UIDLNode } from "../../types";
import { validateUidlSemantic } from "../../validate/validateSemantic";
import { compileB2bPortalPreset, type B2bPortalPresetInput } from "../index.js";
import { compileB2bPortalPreset as compileFromRoot, compileCatalogPage as compileCatalogFromRoot } from "../../index";

const t = (id: string, en: string) => ({ id, en });

function makeInput(overrides?: Partial<B2bPortalPresetInput>): B2bPortalPresetInput {
  return {
    siteId: "b2b-portal",
    workspaceId: "ws-demo",
    generation: 2,
    defaultLocale: "id",
    brand: { name: t("Portal Mitra", "Partner Portal") },
    basePath: "/portal",
    authRoute: "/sign-in",
    signInCommand: "auth.signIn",
    signOutCommand: "auth.signOut",
    audience: { actorKinds: ["portal_user"], roles: ["buyer"], permissions: ["orders.read"] },
    dashboard: {
      name: "overview",
      label: t("Ringkasan", "Overview"),
      kpis: [{ label: t("Pesanan Aktif", "Open Orders"), value: 4 }],
    },
    lists: [
      {
        path: "/portal/orders",
        navLabel: t("Pesanan", "Orders"),
        query: "list_buyer_orders",
        meta: {
          name: "orders",
          label: t("Pesanan", "Orders"),
          titleField: "number",
          fields: [
            { key: "number", label: t("Nomor", "Number"), widget: "TextField" },
            { key: "status", label: t("Status", "Status"), widget: "Select" },
          ],
          columns: [{ field: "number" }, { field: "status" }],
          defaultSort: { field: "number", dir: "desc" },
        },
      },
    ],
    forms: [
      {
        path: "/portal/orders/new",
        navLabel: t("Buat Pesanan", "New Order"),
        meta: {
          name: "orders",
          label: t("Pesanan Baru", "New Order"),
          titleField: "number",
          fields: [{ key: "number", label: t("Nomor", "Number"), widget: "TextField", required: true }],
        },
      },
    ],
    hostCapabilities: {
      collections: ["orders"],
      commands: ["auth.signIn", "auth.signOut"],
    },
    authorizedBindings: {
      byAudience: {
        portal_user: {
          views: ["orders"],
          queries: ["list_buyer_orders"],
          columns: { orders: ["number", "status"] },
        },
      },
    },
    ...overrides,
  };
}

const ids = (node: UIDLNode): string[] => [node.id, ...(node.children ?? []).flatMap(ids)];

describe("compileB2bPortalPreset (U12/U47/U63)", () => {
  it("emits a valid SiteManifest with no-store on every route and localized navigation", () => {
    const result = compileB2bPortalPreset(makeInput());
    const validation = validateSiteManifest(result.manifest);
    expect(validation.ok).toBe(true);
    expect(validation.issues).toEqual([]);
    expect(result.manifest.manifestVersion).toBe("1.0");
    expect(result.manifest.hostCapabilities.commands).toEqual(["auth.signIn", "auth.signOut"]);

    for (const route of result.manifest.routes) {
      expect(route.cache).toBe("no-store");
      expect(resolveRouteCacheControl(route)).toBe("no-store");
      expect(route.viewContext?.surface).toBe(route.kind === "auth" ? "auth" : "portal");
    }

    const routePaths = new Set(result.manifest.routes.map((r) => r.path));
    const navItems = result.manifest.navigation?.flatMap((group) => group.items) ?? [];
    expect(navItems.length).toBe(3);
    for (const item of navItems) {
      expect(item.label.id.length).toBeGreaterThan(0);
      expect(item.label.en.length).toBeGreaterThan(0);
      expect(routePaths.has(item.path)).toBe(true);
    }
  });

  it("compiles deterministic schema- and semantic-valid starter page documents", () => {
    const a = compileB2bPortalPreset(makeInput());
    const b = compileB2bPortalPreset(makeInput());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));

    expect(Object.keys(a.pages).sort()).toEqual(["/portal", "/portal/orders", "/portal/orders/new", "/sign-in"]);
    for (const doc of Object.values(a.pages)) {
      expect(DocumentSchema.safeParse(doc).success).toBe(true);
      expect(validateUidlSemantic(doc).valid).toBe(true);
      expect(new Set(ids(doc.root)).size).toBe(ids(doc.root).length);
    }
    expect(compileFromRoot).toBe(compileB2bPortalPreset);
    expect(typeof compileCatalogFromRoot).toBe("function");
  });

  it("fails closed on unregistered commands, unsafe URLs, empty audience, and route collisions", () => {
    expect(() => compileB2bPortalPreset(makeInput({ signInCommand: "auth.unknown" }))).toThrow(/unregistered_command/);
    expect(() => compileB2bPortalPreset(makeInput({ signOutCommand: "auth.unknown" }))).toThrow(/unregistered_command/);
    expect(() => compileB2bPortalPreset(makeInput({ brand: { name: t("<script>x</script>", "Portal") } }))).toThrow(/unsafe_markup_or_script/);
    expect(() => compileB2bPortalPreset(makeInput({ brand: { name: t("Portal", "Portal"), logo: "javascript:alert(1)" } }))).toThrow(/unsafe_canonical_url/);
    expect(() => compileB2bPortalPreset(makeInput({ authRoute: "//evil.example" }))).toThrow(/unsafe_route_path/);
    expect(() => compileB2bPortalPreset(makeInput({ audience: { actorKinds: [] } }))).toThrow(/unauthorized_binding/);

    const base = makeInput();
    expect(() =>
      compileB2bPortalPreset({
        ...base,
        forms: [{ ...base.forms![0]!, path: "/portal/orders" }],
      }),
    ).toThrow(/duplicate_route_path/);

    expect(() =>
      compileB2bPortalPreset({
        ...base,
        authorizedBindings: { byAudience: { portal_user: { views: ["other_view"], queries: [], columns: {} } } },
      }),
    ).toThrow(/unauthorized_binding/);
  });
});
