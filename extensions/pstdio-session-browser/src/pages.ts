import { definePage, definePlacement, l10n, workbenchModes, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { sessionBrowser } from "../refs";
import { conversation } from "./conversation";
import { create } from "./navigation";
import { conversationTab } from "./tab";

export const draftKind = { kind: "resource-kind" as const, extensionId: "pstdio", id: "session-draft" };

export const viewer = definePlacement({
  id: "conversation",
  mode: workbenchModes.project,
  region: "side",
  tab: conversationTab,
  item: {
    kind: "binding",
    binding: {
      kinds: [workbenchResourceKinds.session, draftKind],
      view: conversation.ref,
      add: { kind: "command", target: { command: create.ref, params: { side: true } } },
    },
  },
});
// The parent of every conversation. It starts a new session, like the page that the navigation opens.
export const sessions = definePage({
  id: "browse",
  title: l10n("sessions.title", "Sessions"),
  icon: "messages-circle",
  path: "conversations",
  mode: workbenchModes.project,
  view: conversation.ref,
  tab: conversationTab,
});
export const compose = definePage({
  id: "compose",
  title: l10n("commands.new", "New session"),
  icon: "message-circle",
  path: "conversations/compose",
  mode: workbenchModes.project,
  parent: sessionBrowser.pages.sessions,
  view: conversation.ref,
  tab: conversationTab,
});
// Both pages below show the viewer's kinds of resource in the same view, so each has to name the panel.
export const session = definePage({
  id: "conversation",
  title: l10n("conversation.title", "Session"),
  icon: "message-circle",
  path: "conversation",
  mode: workbenchModes.project,
  parent: sessions.ref,
  resource: { kinds: [workbenchResourceKinds.session] },
  view: conversation.ref,
  tab: conversationTab,
  panelView: viewer.ref,
});
export const draft = definePage({
  id: "draft",
  title: l10n("commands.new", "New session"),
  icon: "message-circle",
  path: "conversations/new",
  mode: workbenchModes.project,
  parent: sessions.ref,
  resource: { kinds: [draftKind] },
  view: conversation.ref,
  tab: conversationTab,
  panelView: viewer.ref,
});
