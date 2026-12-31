import { describe, expect, it } from "vitest";
import {
  NODE_PROPERTY_DESCRIPTORS,
  NODE_PROPERTY_GROUPS,
  RESPONSIVE_BREAKPOINTS,
  getDocumentPropertyDescriptors,
  getNodePropertyDescriptor,
  validateNodePropertyPatch,
} from "../index";

describe("property descriptors (M3-U-R07b)", () => {
  it("exposes all 6 required contract groups via constants and lookup", () => {
    expect(NODE_PROPERTY_GROUPS).toEqual([
      "style",
      "responsive",
      "visibility",
      "bindings",
      "events",
      "repeat",
    ]);
    expect(NODE_PROPERTY_DESCRIPTORS).toHaveLength(6);

    for (const group of NODE_PROPERTY_GROUPS) {
      const descriptor = getNodePropertyDescriptor(group);
      expect(descriptor).toBeDefined();
      expect(descriptor?.key).toBe(group);
      expect(descriptor?.group).toBe(group);
      expect(descriptor?.securityNote.length).toBeGreaterThan(0);
    }

    expect(getNodePropertyDescriptor("responsive")?.breakpoints).toEqual(RESPONSIVE_BREAKPOINTS);
    expect(getNodePropertyDescriptor("events")?.requiresCapability).toBe("commands");
    expect(getNodePropertyDescriptor("unknown")).toBeUndefined();
    expect(getNodePropertyDescriptor("__proto__")).toBeUndefined();
    expect(getNodePropertyDescriptor("toString")).toBeUndefined();
  });

  it("exposes document-level metadata descriptors", () => {
    const keys = getDocumentPropertyDescriptors().map((d) => d.key);
    expect(keys).toEqual([
      "name",
      "route",
      "theme",
      "presentationPreset",
      "layout",
      "state",
      "dataSources",
      "definitions",
    ]);
  });

  it("fails closed on unknown property groups and allows undefined clears", () => {
    const unknown = validateNodePropertyPatch("arbitraryHtml", "<div>x</div>");
    expect(unknown.ok).toBe(false);
    expect(unknown.errors[0]?.code).toBe("UNKNOWN_PROPERTY");

    for (const group of NODE_PROPERTY_GROUPS) {
      expect(validateNodePropertyPatch(group, undefined).ok).toBe(true);
    }
  });

  it("validates style patches and rejects unknown keys or CSS injection", () => {
    expect(
      validateNodePropertyPatch("style", {
        gap: "12px",
        color: "{semantics.color.primary}",
        padding: { base: "8px", md: "16px" },
        opacity: 0.75,
        typography: "{semantics.typography.headline-medium}",
      }).ok,
    ).toBe(true);

    expect(validateNodePropertyPatch("style", { customProp: "1px" }).ok).toBe(false);
    expect(validateNodePropertyPatch("style", { background: "red; background-image: url(evil)" }).ok).toBe(false);
    expect(validateNodePropertyPatch("style", { color: "expression(alert(1))" }).ok).toBe(false);
    expect(validateNodePropertyPatch("style", { background: "url(javascript:alert(1))" }).ok).toBe(false);
    expect(validateNodePropertyPatch("style", { opacity: 1.5 }).ok).toBe(false);
    expect(validateNodePropertyPatch("style", { gap: {} }).ok).toBe(false);
    expect(validateNodePropertyPatch("style", { gap: { "3xl": "24px" } }).ok).toBe(false);
    expect(validateNodePropertyPatch("style", { typography: { base: "body" } }).ok).toBe(false);
  });

  it("validates responsive patches across canonical breakpoints only", () => {
    expect(
      validateNodePropertyPatch("responsive", {
        padding: { base: "8px", md: "16px" },
        flexDirection: { base: "column", md: "row" },
        maxWidth: { "2xl": "1440px" },
      }).ok,
    ).toBe(true);

    expect(validateNodePropertyPatch("responsive", {}).ok).toBe(false);
    expect(validateNodePropertyPatch("responsive", { sm: "12px" }).ok).toBe(false);
    expect(validateNodePropertyPatch("responsive", { md: { padding: "16px" } }).ok).toBe(false);
    expect(validateNodePropertyPatch("responsive", { gap: { "3xl": "8px" } }).ok).toBe(false);
    expect(validateNodePropertyPatch("responsive", { gap: { sm: null } }).ok).toBe(false);
    expect(validateNodePropertyPatch("responsive", { zIndex: { md: "10" } }).ok).toBe(false);
    expect(validateNodePropertyPatch("responsive", { unknownStyle: { md: "1px" } }).ok).toBe(false);
    expect(validateNodePropertyPatch("responsive", { color: { lg: "red; behavior: url(x)" } }).ok).toBe(false);
  });

  it("validates visibility patches and rejects executable JS or prototype keys", () => {
    expect(
      validateNodePropertyPatch("visibility", {
        condition: { path: "state.isOpen", op: "eq", value: true },
        breakpoints: ["desktop", "wide"],
      }).ok,
    ).toBe(true);
    expect(validateNodePropertyPatch("visibility", { condition: "state.showBanner" }).ok).toBe(true);
    expect(validateNodePropertyPatch("visibility", { condition: true }).ok).toBe(true);

    expect(validateNodePropertyPatch("visibility", { condition: "eval(\"1+1\")" }).ok).toBe(false);
    expect(validateNodePropertyPatch("visibility", { condition: "() => true" }).ok).toBe(false);
    expect(validateNodePropertyPatch("visibility", { condition: "window.isAdmin" }).ok).toBe(false);
    expect(validateNodePropertyPatch("visibility", { condition: "<script>alert(1)</script>" }).ok).toBe(false);
    expect(validateNodePropertyPatch("visibility", { breakpoints: ["phablet"] }).ok).toBe(false);
    expect(validateNodePropertyPatch("visibility", { condition: { path: "state.apiToken", op: "neq", value: "" } }).ok).toBe(false);

    const polluted = JSON.parse("{\"condition\": {\"__proto__\": {\"x\": 1}}}") as Record<string, unknown>;
    expect(validateNodePropertyPatch("visibility", polluted).ok).toBe(false);
  });

  it("validates bindings patches and rejects unknown scopes or secret paths", () => {
    expect(
      validateNodePropertyPatch("bindings", {
        label: "state.title",
        value: { $bind: "data.order.total" },
        hint: "param.helperText",
      }).ok,
    ).toBe(true);

    expect(validateNodePropertyPatch("bindings", { label: "window.location.href" }).ok).toBe(false);
    expect(validateNodePropertyPatch("bindings", { secret: "session.access_token" }).ok).toBe(false);
    expect(validateNodePropertyPatch("bindings", { pwd: "state.password" }).ok).toBe(false);
    expect(validateNodePropertyPatch("bindings", { key: "data.api_key" }).ok).toBe(false);
    expect(validateNodePropertyPatch("bindings", { bad: "not_scoped" }).ok).toBe(false);
    expect(validateNodePropertyPatch("bindings", { bad: "state.constructor.name" }).ok).toBe(false);
    expect(validateNodePropertyPatch("bindings", { bad: { $bind: "state.a", extra: 1 } }).ok).toBe(false);
  });

  it("validates events patches fail-closed against capabilities.commands", () => {
    const allowed = { capabilities: { commands: ["orders.submit"] } };
    expect(
      validateNodePropertyPatch(
        "events",
        {
          onClick: [
            { setState: { path: "form.busy", value: true } },
            { command: { name: "orders.submit", onSuccess: { showSnackbar: { message: "Saved" } } } },
          ],
        },
        allowed,
      ).ok,
    ).toBe(true);

    const denied = validateNodePropertyPatch(
      "events",
      { onClick: { command: { name: "admin.purge" } } },
      allowed,
    );
    expect(denied.ok).toBe(false);
    expect(denied.errors[0]?.code).toBe("COMMAND_NOT_ALLOWED");

    expect(
      validateNodePropertyPatch(
        "events",
        { onClick: { command: { name: "orders.submit" } } },
        { capabilities: { commands: [] } },
      ).ok,
    ).toBe(false);

    expect(
      validateNodePropertyPatch(
        "events",
        { onClick: { command: { name: { $bind: "state.dynamicCmd" } } } },
        allowed,
      ).ok,
    ).toBe(false);

    expect(validateNodePropertyPatch("events", { onClick: "alert(1)" }).ok).toBe(false);
    expect(validateNodePropertyPatch("events", { onClick: { navigate: { route: "javascript:alert(1)" } } }).ok).toBe(false);
    expect(validateNodePropertyPatch("events", { onClick: { api: { url: "javascript:void(0)", method: "GET" } } }).ok).toBe(false);
    expect(validateNodePropertyPatch("events", { onClick: { unknownAction: {} } }).ok).toBe(false);
    expect(validateNodePropertyPatch("events", { onClick: { setState: { path: "__proto__.x", value: 1 } } }).ok).toBe(false);
  });

  it("validates repeat patches and rejects malformed aliases, empty sources, or unbounded counts", () => {
    expect(
      validateNodePropertyPatch("repeat", {
        dataSource: "orders",
        itemName: "order_item",
        useIndex: true,
        maxItems: 100,
      }).ok,
    ).toBe(true);
    expect(validateNodePropertyPatch("repeat", { dataSource: { $bind: "param.rows" } }).ok).toBe(true);
    expect(validateNodePropertyPatch("repeat", { dataSource: [{ id: 1 }] }).ok).toBe(true);

    expect(validateNodePropertyPatch("repeat", { dataSource: "   " }).ok).toBe(false);
    expect(validateNodePropertyPatch("repeat", {}).ok).toBe(false);
    expect(validateNodePropertyPatch("repeat", { dataSource: "session.auth_token" }).ok).toBe(false);
    expect(validateNodePropertyPatch("repeat", { dataSource: "rows", itemName: "123bad" }).ok).toBe(false);
    expect(validateNodePropertyPatch("repeat", { dataSource: "rows", itemName: "item-name" }).ok).toBe(false);
    expect(validateNodePropertyPatch("repeat", { dataSource: "rows", itemName: "constructor" }).ok).toBe(false);
    expect(validateNodePropertyPatch("repeat", { dataSource: "rows", itemName: "eval" }).ok).toBe(false);
    expect(validateNodePropertyPatch("repeat", { dataSource: "rows", maxItems: 0 }).ok).toBe(false);
    expect(validateNodePropertyPatch("repeat", { dataSource: "rows", maxItems: 501 }).ok).toBe(false);
    expect(validateNodePropertyPatch("repeat", { dataSource: "rows", maxItems: 1.5 }).ok).toBe(false);
    expect(validateNodePropertyPatch("repeat", { dataSource: [1, 2, 3] }, { maxRepeatItems: 2 }).ok).toBe(false);
  });
});
