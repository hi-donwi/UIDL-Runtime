import type { UIDLDocument } from "../types";
import { compileCommandFormPage } from "./commandPage.js";
import { compileListPage } from "./list.js";
import { assertUniquePresetRoutes, resolvePresetRoute } from "./hostAction.js";
import type { FormPageMeta, HostCapabilities, ListPageMeta, LocalizedText, RoutePolicy, UiPolicy } from "./types.js";

export interface ForumPresetInput {
  threads: ListPageMeta;
  comments: ListPageMeta;
  threadForm: FormPageMeta;
  commentForm: FormPageMeta;
  commands: { createThread: string; createComment: string };
  labels?: { createThread?: LocalizedText; createComment?: LocalizedText };
  routes?: { threads?: string; newThread?: string; comments?: string; newComment?: string };
  hostCapabilities: HostCapabilities;
  uiPolicy?: UiPolicy;
  routePolicy?: RoutePolicy;
  /** Draws the thread and comment forms as the centred card of `compileFormPage`. They stay full width without this. */
  card?: boolean;
}

export interface ForumPresetResult {
  pages: Record<string, UIDLDocument>;
}

const DEFAULT_THREAD_LABEL: LocalizedText = { id: "Buat utas", en: "Create thread" };
const DEFAULT_COMMENT_LABEL: LocalizedText = { id: "Kirim komentar", en: "Post comment" };

/** Composes thread and comment lists with host-command-backed creation forms. */
export function compileForumPreset(input: ForumPresetInput): ForumPresetResult {
  const routes = {
    threads: resolvePresetRoute(input.routes?.threads, "/forum", "forum thread route"),
    newThread: resolvePresetRoute(input.routes?.newThread, "/forum/new", "new thread route"),
    comments: resolvePresetRoute(input.routes?.comments, "/forum/comments", "forum comment route"),
    newComment: resolvePresetRoute(input.routes?.newComment, "/forum/comments/new", "new comment route"),
  };
  assertUniquePresetRoutes(Object.values(routes));
  const common = { hostCapabilities: input.hostCapabilities, uiPolicy: input.uiPolicy, routePolicy: input.routePolicy };
  const threads = compileListPage(input.threads, {
    ...common,
    createNewActions: [{ navigate: { route: routes.newThread } }],
  });
  const comments = compileListPage(input.comments, {
    ...common,
    createNewActions: [{ navigate: { route: routes.newComment } }],
  });
  const newThread = compileCommandFormPage({
    meta: input.threadForm,
    commandName: input.commands.createThread,
    submitLabel: input.labels?.createThread ?? DEFAULT_THREAD_LABEL,
    options: { ...common, listRoute: routes.threads, useFullWidth: !input.card },
  });
  const newComment = compileCommandFormPage({
    meta: input.commentForm,
    commandName: input.commands.createComment,
    submitLabel: input.labels?.createComment ?? DEFAULT_COMMENT_LABEL,
    options: { ...common, listRoute: routes.comments, useFullWidth: !input.card },
  });
  return {
    pages: {
      [routes.threads]: { ...threads, route: routes.threads },
      [routes.newThread]: { ...newThread, route: routes.newThread },
      [routes.comments]: { ...comments, route: routes.comments },
      [routes.newComment]: { ...newComment, route: routes.newComment },
    },
  };
}
