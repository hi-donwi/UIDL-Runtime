import { describe, expect, it } from "vitest";
import {
  DocumentSchema,
  compileCheckoutPreset,
  compileForumPreset,
  compileMemberPreset,
  createRegistry,
  type DashboardPageMeta,
  type FieldMeta,
  type ForumPresetInput,
  type FormPageMeta,
  type HostCapabilities,
  type ListPageMeta,
  type SettingsPageMeta,
  type UIDLDocument,
  type UIDLNode,
} from "../../index";
import * as RecipeApi from "../index.js";

const label = (id: string, en: string) => ({ id, en });
const textField: FieldMeta = { key: "name", label: label("Nama", "Name"), widget: "TextField" };
const baseCapabilities: HostCapabilities = {
  collections: ["cart_items", "checkout_request", "member_content", "forum_threads", "forum_comments", "thread_request", "comment_request"],
  commands: ["checkout.submit", "membership.manage", "profile.save", "forum.thread.create", "forum.comment.create"],
};

function listMeta(name: string, title = label("Utas", "Threads")): ListPageMeta {
  return {
    name,
    label: title,
    titleField: "name",
    fields: [textField],
    columns: [{ field: "name" }],
    defaultSort: { field: "name", dir: "asc" },
  };
}

function formMeta(name: string, title: ReturnType<typeof label>): FormPageMeta {
  return { name, label: title, titleField: "name", fields: [textField] };
}

function findNode(document: UIDLDocument, id: string): UIDLNode | undefined {
  const visit = (node: UIDLNode): UIDLNode | undefined => {
    if (node.id === id) return node;
    for (const child of node.children ?? []) {
      const found = visit(child);
      if (found) return found;
    }
    for (const children of Object.values(node.slots ?? {})) {
      for (const child of children) {
        const found = visit(child);
        if (found) return found;
      }
    }
    return undefined;
  };
  return visit(document.root);
}

function expectPagesUseRegisteredWidgets(pages: Record<string, UIDLDocument>): void {
  const registry = createRegistry();
  const visit = (node: UIDLNode) => {
    expect(registry.has(node.type), `unregistered widget ${node.type}`).toBe(true);
    for (const child of node.children ?? []) visit(child);
    for (const children of Object.values(node.slots ?? {})) for (const child of children) visit(child);
  };
  for (const page of Object.values(pages)) {
    expect(DocumentSchema.safeParse(page).success).toBe(true);
    visit(page.root);
  }
}

describe("reusable commerce, member, and forum page presets (M2-U-R05, M3-U-R04c)", () => {
  it("composes cart and checkout pages and keeps submit behind an allowlisted host command", () => {
    expect(RecipeApi.compileCheckoutPreset).toBe(compileCheckoutPreset);
    expect(RecipeApi.compileMemberPreset).toBe(compileMemberPreset);
    expect(RecipeApi.compileForumPreset).toBe(compileForumPreset);
    const preset = compileCheckoutPreset({
      cart: listMeta("cart_items", label("Keranjang", "Cart")),
      checkout: formMeta("checkout_request", label("Checkout", "Checkout")),
      submitCommand: "checkout.submit",
      hostCapabilities: baseCapabilities,
      uiPolicy: { lang: "en" },
    });
    expect(Object.keys(preset.pages)).toEqual(["/cart", "/checkout"]);
    expect(findNode(preset.pages["/checkout"], "save-btn")).toMatchObject({
      props: { label: "Place order" },
      events: { onClick: [{ command: { name: "checkout.submit" } }] },
    });
    expect(JSON.stringify(preset.pages["/checkout"])).not.toContain('"mutate"');
    expect(JSON.stringify(preset.pages["/checkout"])).not.toContain("uidl-form-card");
    const carded = compileCheckoutPreset({
      cart: listMeta("cart_items"), checkout: formMeta("checkout_request", label("Checkout", "Checkout")),
      submitCommand: "checkout.submit", hostCapabilities: baseCapabilities, card: true,
    });
    expect(JSON.stringify(carded.pages["/checkout"])).toContain("uidl-form-card");
    expectPagesUseRegisteredWidgets(preset.pages);
    expect(() => compileCheckoutPreset({
      cart: listMeta("cart_items"),
      checkout: formMeta("checkout_request", label("Checkout", "Checkout")),
      submitCommand: "checkout.unknown",
      hostCapabilities: baseCapabilities,
    })).toThrow(/unregistered_command/);
    expect(() => compileCheckoutPreset({
      cart: listMeta("cart_items"),
      checkout: formMeta("checkout_request", label("Checkout", "Checkout")),
      submitCommand: "checkout.submit",
      routes: { cart: "/same", checkout: "/same" },
      hostCapabilities: baseCapabilities,
    })).toThrow(/duplicate_route/);
  });

  it("composes member overview, content and profile surfaces with bilingual host actions", () => {
    const overview: DashboardPageMeta = {
      name: "member-overview",
      label: label("Keanggotaan", "Membership"),
      kpis: [{ label: label("Status", "Status"), value: { $bind: "state.$data.membership.rows.0.name" } }],
      dataSources: { membership: { $query: { collection: "member_content" } } },
    };
    const profile: SettingsPageMeta = {
      name: "member-profile",
      label: label("Profil", "Profile"),
      sections: [{ id: "account", label: label("Akun", "Account"), fields: [textField] }],
    };
    const idPages = compileMemberPreset({
      overview,
      content: listMeta("member_content", label("Konten anggota", "Member content")),
      profile,
      profileSaveCommand: "profile.save",
      actions: [{ id: "manage-membership", label: label("Kelola keanggotaan", "Manage membership"), command: "membership.manage" }],
      hostCapabilities: baseCapabilities,
      uiPolicy: { lang: "id" },
    });
    expect(idPages.pages["/member"].route).toBe("/member");
    expect(findNode(idPages.pages["/member"], "manage-membership")).toMatchObject({
      props: { label: "Kelola keanggotaan" },
      events: { onClick: [{ command: { name: "membership.manage" } }] },
    });
    expect(findNode(idPages.pages["/member/profile"], "settings-save-btn")).toMatchObject({
      props: { label: "Simpan profil" },
      events: { onClick: [{ command: { name: "profile.save" } }] },
    });
    expectPagesUseRegisteredWidgets(idPages.pages);
    expect(() => compileMemberPreset({
      overview,
      actions: [{ id: "manage-membership", label: label("Kelola", "Manage"), command: "membership.unknown" }],
      hostCapabilities: baseCapabilities,
    })).toThrow(/unregistered_command/);
    expect(() => compileMemberPreset({
      overview: {
        ...overview,
        dataSources: { membership: { $query: { collection: "private_members" } } },
      },
      hostCapabilities: baseCapabilities,
    })).toThrow(/hostCapabilities rejected/);
  });

  it("composes forum thread and comment lists and command-backed authoring forms", () => {
    const input: ForumPresetInput = {
      threads: listMeta("forum_threads"),
      comments: listMeta("forum_comments", label("Komentar", "Comments")),
      threadForm: formMeta("thread_request", label("Utas baru", "New thread")),
      commentForm: formMeta("comment_request", label("Komentar baru", "New comment")),
      commands: { createThread: "forum.thread.create", createComment: "forum.comment.create" },
      hostCapabilities: baseCapabilities,
      uiPolicy: { lang: "en" },
    };
    const preset = compileForumPreset(input);
    const carded = compileForumPreset({ ...input, card: true });
    for (const route of ["/forum/new", "/forum/comments/new"]) {
      expect(JSON.stringify(preset.pages[route])).not.toContain("uidl-form-card");
      expect(JSON.stringify(carded.pages[route])).toContain("uidl-form-card");
    }
    expect(Object.keys(preset.pages)).toEqual(["/forum", "/forum/new", "/forum/comments", "/forum/comments/new"]);
    expect(findNode(preset.pages["/forum/new"], "save-btn")).toMatchObject({
      props: { label: "Create thread" },
      events: { onClick: [{ command: { name: "forum.thread.create" } }] },
    });
    expect(findNode(preset.pages["/forum/comments/new"], "save-btn")).toMatchObject({
      props: { label: "Post comment" },
      events: { onClick: [{ command: { name: "forum.comment.create" } }] },
    });
    expectPagesUseRegisteredWidgets(preset.pages);
    expect(() => compileForumPreset({
      threads: listMeta("forum_threads"),
      comments: listMeta("forum_comments"),
      threadForm: formMeta("thread_request", label("Utas", "Thread")),
      commentForm: formMeta("comment_request", label("Komentar", "Comment")),
      commands: { createThread: "forum.thread.unknown", createComment: "forum.comment.create" },
      hostCapabilities: baseCapabilities,
    })).toThrow(/unregistered_command/);
    expect(() => compileForumPreset({
      threads: listMeta("forum_threads"),
      comments: listMeta("forum_comments"),
      threadForm: formMeta("thread_request", label("Utas", "Thread")),
      commentForm: formMeta("comment_request", label("Komentar", "Comment")),
      commands: { createThread: "forum.thread.create", createComment: "forum.comment.create" },
      routes: { threads: "/same", newThread: "/same" },
      hostCapabilities: baseCapabilities,
    })).toThrow(/duplicate_route/);
  });
});
