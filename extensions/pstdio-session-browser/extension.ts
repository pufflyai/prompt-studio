import {
  defineExtension,
  defineKeybinding,
  defineNavigationItem,
  defineNavigationTree,
  defineStatusBarItem,
  l10n,
  packageAsset,
  viewDataEvents,
  workbenchModes,
  workbenchPages,
  workbenchResourceKinds,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { askAgent } from "./src/ask-agent";
import { search } from "./src/browse";
import { browseChangeHeads, changeHeads, readChange } from "./src/changes";
import { conversation, links } from "./src/conversation";
import { copySessionId } from "./src/copy-session-id";
import { copySessionNickname } from "./src/copy-session-nickname";
import { quotaHistory, quotas } from "./src/legacy-quotas";
import { list, widgetList } from "./src/lists";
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
import { compose, draft, draftKind, session, sessions, viewer } from "./src/pages";
import { quotaAvailability } from "./src/quota-availability";
import { quotaRestart, quotaRestartHook } from "./src/quota-restart";
import { sessionActions } from "./src/session-actions";
import { pinSession, sessionPinsIndex } from "./src/session-pins";
import { suggestionSettingProperties, suggestionSettings, suggestionSettingsPanel } from "./src/suggestion-settings";
import { watch } from "./src/watch";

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
  resourceKinds: [sessionActions],
  views: [conversation, list, widgetList, links, suggestionSettings],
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
      action: { kind: "status", item: sessionsStatus.ref },
    }),
  ],
});
