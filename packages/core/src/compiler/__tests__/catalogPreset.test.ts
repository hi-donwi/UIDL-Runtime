import { describe, expect, it } from "vitest";
import { DocumentSchema } from "../../schemas/document";
import type { UIDLNode } from "../../types";
import { validateUidlSemantic } from "../../validate/validateSemantic";
import {
  CATALOG_DEFAULT_PRIVATE_COLUMNS,
  compileCatalogPage,
  type CatalogPageMeta,
} from "../index.js";

const t = (id: string, en: string) => ({ id, en });
const caps = { collections: ["catalog_public"], commands: [] };

const baseMeta: CatalogPageMeta = {
  name: "products",
  route: "/catalog",
  brand: { name: "Storefront" },
  nav: [{ label: t("Katalog", "Catalog"), route: "/catalog" }],
  hero: {
    badge: t("Terbaru", "Featured"),
    title: t("Katalog Produk", "Product Catalog"),
    subtitle: t("Temukan produk pilihan", "Discover curated products"),
    primary: { label: t("Lihat Semua", "Browse All"), route: "/catalog" },
  },
  summary: [
    { label: t("Total SKU", "Total SKUs"), value: "120" },
    { label: t("Kategori", "Categories"), value: "8" },
  ],
  searchPlaceholder: t("Cari nama produk", "Search product name"),
  filters: [
    {
      field: "category",
      label: t("Kategori", "Category"),
      options: [{ value: "hardware", label: t("Perangkat", "Hardware") }],
    },
    { field: "title", label: t("Judul", "Title") },
  ],
  emptyState: {
    title: t("Produk tidak ditemukan", "No products found"),
    body: t("Ubah filter Anda", "Adjust your filters"),
  },
  binding: {
    view: "catalog_public",
    query: "list_public_items",
    columns: ["slug", "title", "category", "price"],
    columnLabels: {
      slug: t("Kode", "Slug"),
      title: t("Nama", "Title"),
      category: t("Kategori", "Category"),
      price: t("Harga", "Price"),
    },
  },
  footer: { text: t("Katalog publik", "Public catalog"), links: [{ label: t("Beranda", "Home"), route: "/" }] },
};

function find(node: UIDLNode, id: string): UIDLNode | undefined {
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const hit = find(child, id);
    if (hit) return hit;
  }
  return undefined;
}

const ids = (node: UIDLNode): string[] => [node.id, ...(node.children ?? []).flatMap(ids)];

describe("compileCatalogPage (U12/U47/U63)", () => {
  it("compiles a valid deterministic public catalog document in id and en", () => {
    const idDoc = compileCatalogPage(baseMeta, { hostCapabilities: caps, uiPolicy: { lang: "id" } });
    const enDoc = compileCatalogPage(baseMeta, { hostCapabilities: caps, uiPolicy: { lang: "en" } });

    expect(JSON.stringify(idDoc)).toBe(JSON.stringify(compileCatalogPage(baseMeta, { hostCapabilities: caps, uiPolicy: { lang: "id" } })));
    expect(new Set(ids(idDoc.root)).size).toBe(ids(idDoc.root).length);
    expect(DocumentSchema.safeParse(idDoc).success).toBe(true);
    expect(DocumentSchema.safeParse(enDoc).success).toBe(true);
    expect(validateUidlSemantic(idDoc).valid).toBe(true);
    expect(validateUidlSemantic(enDoc).valid).toBe(true);

    expect(find(idDoc.root, "landing-products-hero-title")).toMatchObject({
      props: { value: "Katalog Produk", className: "wrap-anywhere" },
      style: { fontSize: { base: "text-3xl", md: "text-5xl" } },
    });
    expect(find(enDoc.root, "landing-products-hero-title")?.props).toMatchObject({ value: "Product Catalog" });
    expect(find(idDoc.root, "catalog-products-empty-title")?.props).toMatchObject({ value: "Produk tidak ditemukan" });
    expect(find(enDoc.root, "catalog-products-empty-title")?.props).toMatchObject({ value: "No products found" });
    expect(find(idDoc.root, "catalog-products-search")?.props).toMatchObject({ placeholder: "Cari nama produk" });
    expect(find(enDoc.root, "catalog-products-search")?.props).toMatchObject({ placeholder: "Search product name" });
    expect(idDoc.dataSources?.items).toMatchObject({ $query: { collection: "catalog_public" } });
    expect(find(idDoc.root, "catalog-products-items")?.props).toMatchObject({
      dataSource: "items",
      emptyMessage: "Produk tidak ditemukan",
      columns: [
        { key: "slug", label: "Kode" },
        { key: "title", label: "Nama" },
        { key: "category", label: "Kategori" },
        { key: "price", label: "Harga" },
      ],
    });
  });

  it("rejects private columns on the guest surface fail-closed", () => {
    expect(CATALOG_DEFAULT_PRIVATE_COLUMNS).toContain("cost");
    expect(CATALOG_DEFAULT_PRIVATE_COLUMNS).toContain("margin");
    expect(CATALOG_DEFAULT_PRIVATE_COLUMNS).toContain("internal_notes");

    for (const column of ["cost", "Cost", "margin", "internal_notes"]) {
      const meta: CatalogPageMeta = {
        ...baseMeta,
        binding: { ...baseMeta.binding, columns: ["slug", column] },
      };
      expect(() => compileCatalogPage(meta, { hostCapabilities: caps })).toThrow(/private_column_exposed/);
    }

    expect(() =>
      compileCatalogPage(
        { ...baseMeta, binding: { ...baseMeta.binding, columns: ["slug", "wholesale_floor"] } },
        { hostCapabilities: caps, privateColumns: ["wholesale_floor"] },
      ),
    ).toThrow(/private_column_exposed/);

    expect(() =>
      compileCatalogPage(
        { ...baseMeta, filters: [{ field: "cost", label: t("Biaya", "Cost") }] },
        { hostCapabilities: caps },
      ),
    ).toThrow(/private_column_exposed/);
  });

  it("enforces collection, column, and authorizedBindings allowlists", () => {
    expect(() => compileCatalogPage(baseMeta, { hostCapabilities: { collections: [], commands: [] } })).toThrow(/unknown_collection/);
    expect(() =>
      compileCatalogPage({ ...baseMeta, binding: { ...baseMeta.binding, columns: [] } }, { hostCapabilities: caps }),
    ).toThrow(/at least one public column/);
    expect(() =>
      compileCatalogPage(baseMeta, { hostCapabilities: caps, allowedColumns: ["slug", "title"] }),
    ).toThrow(/unauthorized_binding/);
    expect(() =>
      compileCatalogPage(baseMeta, {
        hostCapabilities: caps,
        authorizedBindings: {
          byAudience: { guest: { views: ["catalog_public"], queries: ["list_public_items"], columns: { catalog_public: ["slug"] } } },
        },
      }),
    ).toThrow(/unauthorized_binding/);
  });

  it("rejects unsafe markup, scripts, and unsafe URLs", () => {
    expect(() =>
      compileCatalogPage({ ...baseMeta, brand: { name: "<script>alert(1)</script>" } }, { hostCapabilities: caps }),
    ).toThrow(/unsafe_markup_or_script/);
    expect(() =>
      compileCatalogPage({ ...baseMeta, route: "javascript:alert(1)" }, { hostCapabilities: caps }),
    ).toThrow(/unsafe_route_path/);
    expect(() =>
      compileCatalogPage({ ...baseMeta, hero: { ...baseMeta.hero, image: "javascript:alert(1)" } }, { hostCapabilities: caps }),
    ).toThrow(/unsafe_canonical_url/);
    expect(() =>
      compileCatalogPage({ ...baseMeta, nav: [{ label: t("X", "X"), route: "//evil.example" }] }, { hostCapabilities: caps }),
    ).toThrow(/unsafe_route_path/);
  });
});
