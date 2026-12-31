/**
 * Generic public catalog preset — localized, safe, fail-closed public view binding.
 * Reuses `compileLandingPage` for brand bar, hero, and footer.
 */

import type { SiteManifestAuthorizedBindings } from "../schema/siteManifestConstants.js";
import { normalizeRoutePath } from "../schema/siteManifestConstants.js";
import type { UIDLDocument, UIDLNode } from "../types";
import type { Language } from "../utils/i18n";
import { CATALOG_DEFAULT_PRIVATE_COLUMNS, validateCatalogBinding, validateCatalogMetadata } from "./catalogValidation.js";
import { compileLandingPage, type HeroSection, type LandingAction } from "./landing.js";
import type { HostCapabilities, LocalizedText, UiPolicy } from "./types.js";

export { CATALOG_DEFAULT_PRIVATE_COLUMNS };

export interface CatalogSummaryMetric { label: LocalizedText; value: string; }
export interface CatalogFilterOption { value: string; label: LocalizedText; }
export interface CatalogFilterSpec { field: string; label: LocalizedText; options?: CatalogFilterOption[]; }

export interface CatalogPublicViewBinding {
  view: string;
  query?: string;
  columns: string[];
  columnLabels?: Record<string, LocalizedText>;
}
export interface CatalogPageMeta {
  name: string;
  route?: string;
  brand: { name: string; logo?: string };
  nav?: LandingAction[];
  hero: Omit<HeroSection, "kind" | "id">;
  summary?: CatalogSummaryMetric[];
  searchPlaceholder?: LocalizedText;
  filters?: CatalogFilterSpec[];
  emptyState?: { title: LocalizedText; body?: LocalizedText };
  layout?: "grid" | "list";
  binding: CatalogPublicViewBinding;
  pageSize?: number;
  footer?: { text: LocalizedText; links?: LandingAction[] };
}
export interface CompileCatalogOptions {
  hostCapabilities: HostCapabilities;
  uiPolicy?: UiPolicy;
  docId?: string;
  privateColumns?: readonly string[]; allowedColumns?: readonly string[];
  authorizedBindings?: SiteManifestAuthorizedBindings;
}

const BORDER_COLOR = "{primitives.color.border}";
const TEXT_SECONDARY = "{primitives.color.text-secondary}";
const CARD_STYLE = { display: "flex", flexDirection: "column", gap: "gap-3", padding: "p-6", borderWidth: "border", borderColor: BORDER_COLOR, borderRadius: "rounded-xl" } as const;

function buildSummaryNode(prefix: string, summary: CatalogSummaryMetric[], lang: Language): UIDLNode {
  return {
    id: `${prefix}-summary`,
    type: "GridView",
    style: { display: "grid grid-cols-1 md:grid-cols-3", gap: "gap-6", padding: "px-6 py-16", width: "w-full" },
    children: summary.map((item, idx) => ({
      id: `${prefix}-summary-${idx}`,
      type: "Column",
      style: CARD_STYLE,
      children: [
        { id: `${prefix}-summary-${idx}-label`, type: "Text", props: { value: item.label[lang] ?? item.label.en }, style: { color: TEXT_SECONDARY } },
        { id: `${prefix}-summary-${idx}-value`, type: "Text", props: { value: item.value }, style: { fontSize: "text-3xl", fontWeight: 700 } },
      ],
    })),
  };
}

function buildFilterNode(prefix: string, filter: CatalogFilterSpec, lang: Language): UIDLNode {
  const label = filter.label[lang] ?? filter.label.en;
  const reset = [{ setState: { path: `filter_${filter.field}`, value: null } }, { setState: { path: "page", value: 1 } }];
  if (filter.options && filter.options.length > 0) {
    return {
      id: `${prefix}-filter-${filter.field}`,
      type: "Select",
      style: { width: { base: "w-full", md: "w-52" } },
      props: {
        label,
        value: { $bind: `state.filter_${filter.field}` },
        options: [
          { value: "", label: lang === "id" ? `Semua ${label}` : `All ${label}` },
          ...filter.options.map((opt) => ({ value: opt.value, label: opt.label[lang] ?? opt.label.en })),
        ],
      },
      events: { onChange: reset },
    };
  }
  return {
    id: `${prefix}-filter-${filter.field}`,
    type: "TextField",
    style: { width: { base: "w-full", md: "w-48" } },
    props: { label, placeholder: lang === "id" ? `Cari ${label}` : `Filter ${label}`, value: { $bind: `state.filter_${filter.field}` } },
    events: { onChange: reset },
  };
}

function buildControlsNode(prefix: string, meta: CatalogPageMeta, lang: Language): UIDLNode {
  const placeholder = meta.searchPlaceholder
    ? meta.searchPlaceholder[lang] ?? meta.searchPlaceholder.en
    : lang === "id" ? "Cari item katalog" : "Search catalog items";
  return {
    id: `${prefix}-controls`,
    type: "Row",
    style: { display: "flex", flexDirection: { base: "column", md: "row" }, gap: "gap-4", width: "w-full" },
    children: [
      {
        id: `${prefix}-search`,
        type: "TextField",
        style: { width: { base: "w-full", md: "w-64" } },
        props: { label: lang === "id" ? "Cari" : "Search", placeholder, value: { $bind: "state.search" } },
        events: { onChange: [{ setState: { path: "search", value: null } }, { setState: { path: "page", value: 1 } }] },
      },
      ...(meta.filters ?? []).map((filter) => buildFilterNode(prefix, filter, lang)),
    ],
  };
}

function buildResultsNode(prefix: string, meta: CatalogPageMeta, lang: Language, uiPolicy?: UiPolicy): UIDLNode {
  const say = (value: LocalizedText) => value[lang] ?? value.en;
  const emptyTitle = meta.emptyState?.title ? say(meta.emptyState.title) : lang === "id" ? "Belum ada item yang sesuai" : "No matching items found";
  const emptyBody = meta.emptyState?.body ? say(meta.emptyState.body) : lang === "id" ? "Coba ubah kata kunci atau filter pencarian." : "Try adjusting your search keyword or filters.";
  const columns = meta.binding.columns.map((key) => ({ key, label: meta.binding.columnLabels?.[key] ? say(meta.binding.columnLabels[key]!) : key }));
  return {
    id: `${prefix}-catalog`,
    type: "Column",
    style: { display: "flex", flexDirection: "column", gap: "gap-6", padding: "p-6", width: "w-full" },
    children: [
      buildControlsNode(prefix, meta, lang),
      { id: `${prefix}-loading`, type: "Text", props: { value: lang === "id" ? "Memuat katalog..." : "Loading catalog..." }, style: { color: TEXT_SECONDARY }, visibility: { condition: { "==": [{ path: "state.$data.items.status" }, { literal: "loading" }] } } },
      { id: `${prefix}-error`, type: "Text", props: { value: lang === "id" ? "Gagal memuat katalog." : "Failed to load catalog." }, style: { color: "{primitives.color.error}" }, visibility: { condition: { "==": [{ path: "state.$data.items.status" }, { literal: "error" }] } } },
      {
        id: `${prefix}-empty`,
        type: "Column",
        style: { ...CARD_STYLE, alignItems: "center" },
        visibility: { condition: { and: [{ "==": [{ path: "state.$data.items.status" }, { literal: "success" }] }, { "==": [{ path: "state.$data.items.total" }, { literal: 0 }] }] } },
        children: [
          { id: `${prefix}-empty-title`, type: "Text", props: { value: emptyTitle, heading: 3 }, style: { fontWeight: 600 } },
          { id: `${prefix}-empty-body`, type: "Text", props: { value: emptyBody }, style: { color: TEXT_SECONDARY } },
        ],
      },
      {
        id: `${prefix}-items`,
        type: "DataTable",
        style: { width: "w-full" },
        props: { dataSource: "items", columns, emptyMessage: emptyTitle, showIndex: false, paginate: false, locale: lang === "id" ? "id-ID" : "en-US", ...(uiPolicy?.currency ? { currency: uiPolicy.currency } : {}) },
      },
      {
        id: `${prefix}-pager`,
        type: "PageBar",
        style: { borderWidth: "border-t", borderColor: BORDER_COLOR },
        props: { total: { $bind: "state.$data.items.total" }, page: { $bind: "state.page" }, pageSize: { $bind: "state.pageSize" } },
        events: { onPageChange: [{ setState: { path: "page", value: null } }], onPageSizeChange: [{ setState: { path: "pageSize", value: null } }] },
      },
    ],
  };
}

/** Compiles a generic public catalog page bound strictly to an allowlisted public view. */
export function compileCatalogPage(meta: CatalogPageMeta, options: CompileCatalogOptions): UIDLDocument {
  const route = normalizeRoutePath(meta.route ?? "/catalog");
  const problems = [...validateCatalogMetadata(meta, route), ...validateCatalogBinding(meta, options, route)];
  if (problems.length > 0) throw new Error(`compileCatalogPage: ${problems.join("; ")}`);

  const lang: Language = options.uiPolicy?.lang ?? "id";
  const prefix = `catalog-${meta.name}`;
  const docId = options.docId ?? `catalog-${meta.name.toLowerCase()}`;
  const chrome = compileLandingPage(
    { name: meta.name, brand: meta.brand, nav: meta.nav, sections: [{ kind: "hero", id: "hero", ...meta.hero }], footer: meta.footer, route },
    { hostCapabilities: options.hostCapabilities, uiPolicy: options.uiPolicy, docId },
  );
  const state: Record<string, unknown> = { search: "", page: 1, pageSize: meta.pageSize ?? 24 };
  const filters = (meta.filters ?? []).map((f) => {
    state[`filter_${f.field}`] = "";
    return { field: f.field, op: "eq", value: { $bind: `state.filter_${f.field}` } };
  });
  const body: UIDLNode[] = [
    ...(meta.summary?.length ? [buildSummaryNode(prefix, meta.summary, lang)] : []),
    buildResultsNode(prefix, meta, lang, options.uiPolicy),
  ];
  const children = chrome.root.children ?? [];
  // A catalog's hero introduces the list under it, so it takes less height than a landing hero.
  const head = (meta.footer ? children.slice(0, -1) : children).map((node) =>
    node.id === `landing-${meta.name}-hero` ? { ...node, style: { ...node.style, padding: "px-6 py-12" } } : node,
  );
  const tail = meta.footer ? children.slice(-1) : [];
  return {
    ...chrome,
    state,
    dataSources: { items: { $query: { collection: meta.binding.view, ...(filters.length ? { filters } : {}), search: { $bind: "state.search" }, page: { number: { $bind: "state.page" }, size: { $bind: "state.pageSize" } } } } },
    root: { ...chrome.root, children: [...head, ...body, ...tail] },
  };
}
