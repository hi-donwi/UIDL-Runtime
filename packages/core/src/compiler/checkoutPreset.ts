import type { UIDLDocument } from "../types";
import { compileCommandFormPage } from "./commandPage.js";
import { compileListPage } from "./list.js";
import { assertUniquePresetRoutes, resolvePresetRoute } from "./hostAction.js";
import type { FormPageMeta, HostCapabilities, ListPageMeta, LocalizedText, RoutePolicy, UiPolicy } from "./types.js";

export interface CheckoutPresetInput {
  cart: ListPageMeta;
  checkout: FormPageMeta;
  submitCommand: string;
  submitLabel?: LocalizedText;
  routes?: { cart?: string; checkout?: string };
  hostCapabilities: HostCapabilities;
  uiPolicy?: UiPolicy;
  routePolicy?: RoutePolicy;
  /** Draws the checkout form as the centred card of `compileFormPage`. It stays full width without this. */
  card?: boolean;
}

export interface CheckoutPresetResult {
  pages: Record<string, UIDLDocument>;
}

const DEFAULT_SUBMIT_LABEL: LocalizedText = { id: "Buat pesanan", en: "Place order" };

/** Composes a cart list and checkout form without calculating prices or changing order state. */
export function compileCheckoutPreset(input: CheckoutPresetInput): CheckoutPresetResult {
  const cartRoute = resolvePresetRoute(input.routes?.cart, "/cart", "cart route");
  const checkoutRoute = resolvePresetRoute(input.routes?.checkout, "/checkout", "checkout route");
  assertUniquePresetRoutes([cartRoute, checkoutRoute]);
  const cart = compileListPage(input.cart, {
    hostCapabilities: input.hostCapabilities,
    uiPolicy: input.uiPolicy,
    routePolicy: input.routePolicy,
    createNewActions: [{ navigate: { route: checkoutRoute } }],
  });
  const checkout = compileCommandFormPage({
    meta: input.checkout,
    commandName: input.submitCommand,
    submitLabel: input.submitLabel ?? DEFAULT_SUBMIT_LABEL,
    options: {
      hostCapabilities: input.hostCapabilities,
      uiPolicy: input.uiPolicy,
      routePolicy: input.routePolicy,
      listRoute: cartRoute,
      useFullWidth: !input.card,
    },
  });
  return { pages: { [cartRoute]: { ...cart, route: cartRoute }, [checkoutRoute]: { ...checkout, route: checkoutRoute } } };
}
