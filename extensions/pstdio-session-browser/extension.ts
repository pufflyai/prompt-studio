import {
  accountEvents,
  type ControlValueMap,
  defineExtension,
  defineKeybinding,
  defineNavigationItem,
  defineNavigationTree,
  definePage,
  definePlacement,
  defineStatusBarItem,
  l10n,
  packageAsset,
  viewDataEvents,
  workbenchModes,
  workbenchPages,
  workbenchResourceKinds,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { sessionBrowser } from "./refs";
import { act } from "./src/actions";
import { askAgent } from "./src/ask-agent";
import {
  browse,
  browseHeader,
  browsePage,
  browseWidget,
  browseWidgetPage,
  pinDroppedSession,
  search,
} from "./src/browse";
import { browseChangeHeads, changeHeads, readChange } from "./src/changes";
import { connectionRefresh } from "./src/controls";
import { copySessionId } from "./src/copy-session-id";
import { copySessionNickname } from "./src/copy-session-nickname";
import { quotaHistory, quotas } from "./src/legacy-quotas";
import { listSessionLinks } from "./src/linked-resources";
import { nativeSubmissionIndex } from "./src/native-submission";
import {
  archive,
  create,
  fork,
  newInViewer,
  open,
  remove,
  rename,
  resolve,
  stop,
  switchConversation,
} from "./src/navigation";
import { actionBarPresentation, chatPresentation, treePresentation } from "./src/presentations";
import { quotaAvailability } from "./src/quota-availability";
import { quotaRestart, quotaRestartHook } from "./src/quota-restart";
import { renderConversation } from "./src/rich-views";
import { pinSession, sessionPinsChanged, sessionPinsIndex } from "./src/session-pins";
import { composerControls, readSnapshot } from "./src/snapshot";
import { suggestionSettingProperties, suggestionSettings, suggestionSettingsPanel } from "./src/suggestion-settings";
import { conversationTab } from "./src/tab";
import { watch } from "./src/watch";

const draftKind = { kind: "resource-kind" as const, extensionId: "pstdio", id: "session-draft" };
const conversation = defineComponentView({
  id: "conversation",
  title: l10n("conversation.title", "Session"),
  icon: "message-circle",
  presentation: chatPresentation,
  source: {
    draftKey: "draft",
    browserDraft: {},
    initial: {
      messages: [],
      readOnly: true,
      nativeLinks: true,
      operations: [connectionRefresh],
      nativeHarnessAccount: { controlId: "harness" },
      controls: composerControls,
    },
    refreshEvents: [viewDataEvents.sessionsChanged, viewDataEvents.workspacesChanged, accountEvents.changed],
    query: (ctx, { renderer, values }) => readSnapshot(ctx, renderer.resource, values as ControlValueMap | undefined),
    stream: watch.ref,
    onAction: act,
  },
});
const viewer = definePlacement({
  id: "conversation",
  mode: workbenchModes.project,
  region: "side",
  tab: conversationTab,
  item: {
    kind: "binding",
    binding: {
      kinds: [workbenchResourceKinds.session, draftKind],
      view: conversation.ref,
      cardinality: "many",
      add: { kind: "command", target: { command: create.ref, params: { side: true } } },
    },
  },
});
const compose = definePage({
  id: "compose",
  title: l10n("commands.new", "New session"),
  icon: "message-circle",
  path: "conversations/compose",
  mode: workbenchModes.project,
  parent: sessionBrowser.pages.sessions,
  main: { kind: "view", view: conversation.ref, cardinality: "one", presentation: "page", tab: conversationTab },
  slots: [],
});
const sessions = definePage({
  id: "browse",
  title: l10n("sessions.title", "Sessions"),
  icon: "messages-circle",
  path: "conversations",
  mode: workbenchModes.project,
  main: { kind: "group", default: compose.ref },
  slots: [],
});
const session = definePage({
  id: "conversation",
  title: l10n("conversation.title", "Session"),
  icon: "message-circle",
  path: "conversation",
  mode: workbenchModes.project,
  parent: sessions.ref,
  resource: { kinds: [workbenchResourceKinds.session] },
  main: { kind: "view", view: conversation.ref, cardinality: "one", presentation: "page", tab: conversationTab },
  panelView: viewer.ref,
  slots: [],
});
const draft = definePage({
  id: "draft",
  title: l10n("commands.new", "New session"),
  icon: "message-circle",
  path: "conversations/new",
  mode: workbenchModes.project,
  parent: sessions.ref,
  resource: { kinds: [draftKind] },
  main: { kind: "view", view: conversation.ref, cardinality: "one", presentation: "page", tab: conversationTab },
  panelView: viewer.ref,
  slots: [],
});
const listHeader = defineComponentView({
  id: "list-header",
  title: l10n("sessions.actions", "Session actions"),
  presentation: actionBarPresentation,
  source: { orientation: "horizontal", query: (_ctx, input) => browseHeader(input) },
});
const list = defineComponentView({
  id: "list",
  title: l10n("sessions.title", "Sessions"),
  icon: "messages-circle",
  presentation: treePresentation,
  source: {
    searchable: true,
    searchPlaceholder: l10n("sessions.search", "Search sessions"),
    defaultExpandedNodeIds: ["workspace-sessions"],
    structure: [{ id: "sessions", label: l10n("sessions.title", "Sessions"), collapsible: false }],
    refreshEvents: [viewDataEvents.sessionsChanged, sessionPinsChanged],
    body: browse,
    page: browsePage,
    onMove: pinDroppedSession,
  },
});
// Experiment behind the `sessions_widget_enabled` flag: global search covers sessions, so the widget has none.
const widgetList = defineComponentView({
  id: "widget-list",
  title: l10n("sessions.title", "Sessions"),
  icon: "messages-circle",
  header: { view: listHeader.ref },
  presentation: treePresentation,
  source: {
    defaultExpandedNodeIds: ["workspace-sessions"],
    structure: [{ id: "sessions", collapsible: false }],
    refreshEvents: [viewDataEvents.sessionsChanged, sessionPinsChanged],
    body: browseWidget,
    page: browseWidgetPage,
    onMove: pinDroppedSession,
  },
});
// The status bar shows "Sessions" with a new-activity dot. Its popover holds the list.
const sessionsStatus = defineStatusBarItem({
  id: "sessions",
  label: l10n("sessions.title", "Sessions"),
  icon: "messages-circle",
  popover: widgetList.ref,
  activity: {
    resourceKind: workbenchResourceKinds.session,
    browseHeads: browseChangeHeads.ref,
    refreshEvents: [viewDataEvents.sessionsChanged],
    refreshFields: ["change_positions", "archived"],
  },
  slot: workbenchSlots.statusBarLeading,
  // TODO(SDK): drop the cast once the released SDK types optional `view`, `label` and `activity`.
} as unknown as Parameters<typeof defineStatusBarItem>[0]);

const links = defineComponentView({
  id: "linked-resources",
  title: l10n("links.related", "Related resources"),
  icon: "link",
  presentation: treePresentation,
  source: {
    body: listSessionLinks,
    refreshEvents: [
      viewDataEvents.resourceAnchorsChanged,
      viewDataEvents.resourcesChanged,
      viewDataEvents.sessionsChanged,
      viewDataEvents.workspacesChanged,
    ],
  },
});
export default defineExtension({
  defaultLocale: "en",
  translations: {
    es: packageAsset("./l10n/es.json", import.meta.url),
    fr: packageAsset("./l10n/fr.json", import.meta.url),
    ja: packageAsset("./l10n/ja.json", import.meta.url),
    ko: packageAsset("./l10n/ko.json", import.meta.url),
    sv: packageAsset("./l10n/sv.json", import.meta.url),
    "zh-Hans": packageAsset("./l10n/zh-Hans.json", import.meta.url),
    "zh-Hant": packageAsset("./l10n/zh-Hant.json", import.meta.url),
  },
  settings: { properties: suggestionSettingProperties },
  settingsPanels: [suggestionSettingsPanel],
  storageIndexes: [nativeSubmissionIndex, sessionPinsIndex],
  hooks: [quotaRestartHook],
  commands: [
    askAgent,
    quotas,
    quotaHistory,
    browseChangeHeads,
    changeHeads,
    readChange,
    quotaRestart,
    quotaAvailability,
    pinSession,
    create,
    newInViewer,
    open,
    copySessionId,
    copySessionNickname,
    rename,
    archive,
    remove,
    fork,
    stop,
    switchConversation,
    resolve,
    watch,
  ],
  views: [renderConversation(conversation, links.ref), list, widgetList, listHeader, links, suggestionSettings],
  pages: [sessions, compose, session, draft],
  placements: [viewer],
  statusBarItems: [sessionsStatus],
  navigationItems: [
    defineNavigationItem({
      id: "sessions",
      owner: workbenchModes.project,
      label: l10n("sessions.title", "Sessions"),
      icon: "messages-circle",
      action: { kind: "page", page: sessions.ref },
      activity: {
        resourceKind: workbenchResourceKinds.session,
        browseHeads: browseChangeHeads.ref,
        refreshEvents: [viewDataEvents.sessionsChanged],
        refreshFields: ["change_positions", "archived"],
      },
    }),
  ],
  navigationTrees: [
    defineNavigationTree({ id: "sessions", owner: sessions.ref, view: list.ref, resourceScope: "project" }),
    defineNavigationTree({
      id: "legacy-sessions",
      owner: workbenchPages.sessions,
      view: list.ref,
      resourceScope: "project",
    }),
  ],
  commandPaletteResources: [search],
  resourcePresentations: [
    {
      resourceKind: workbenchResourceKinds.session,
      resolve: resolve.ref,
      refreshEvents: [viewDataEvents.sessionsChanged],
    },
  ],
  keybindings: [
    defineKeybinding({
      id: "new-in-viewer",
      layer: "current",
      key: "N",
      targetScope: "panel",
      when: { resourceType: [workbenchResourceKinds.session, draftKind], view: conversation.ref },
      action: { kind: "command", target: { command: newInViewer.ref } },
    }),
    defineKeybinding({
      id: "new-session",
      layer: "create",
      key: "S",
      action: { kind: "command", target: { command: create.ref, params: {} } },
    }),
    defineKeybinding({
      id: "go-sessions",
      layer: "go",
      key: "S",
      sticky: true,
      // TODO(SDK): drop the cast once the released SDK types the `status` navigation target.
      action: { kind: "status", item: sessionsStatus.ref } as unknown as Parameters<
        typeof defineKeybinding
      >[0]["action"],
    }),
  ],
});
