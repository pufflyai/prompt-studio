import { definePage, defineView, l10n, packageAsset, workbenchModes } from "@pstdio/sdk/extensions";
import { agentsPageReference } from "./navigation";
import { agentKind } from "./profiles";

export const agentActivityView = defineView({
  id: "agent-activity",
  title: l10n("agents.activity", "Activity"),
  body: {
    kind: "webview",
    entry: packageAsset("./ui/activity-entry.tsx", import.meta.url),
    capabilities: ["commands.execute", "navigation.open"],
  },
});

export const agentSettingsView = defineView({
  id: "agent-settings-content",
  title: l10n("agents.settings", "Settings"),
  body: {
    kind: "webview",
    entry: packageAsset("./ui/settings-entry.tsx", import.meta.url),
    capabilities: ["commands.execute", "navigation.open", "editing.session"],
  },
});

export const agentSettingsPage = definePage({
  id: "agent-settings",
  title: l10n("agents.settings", "Settings"),
  path: "settings",
  mode: workbenchModes.project,
  parent: agentsPageReference,
  resource: { kinds: [{ kind: "resource-kind", id: agentKind }] },
  params: {
    "settings-tab": { type: "string", default: "instructions", values: ["instructions", "memory", "routines"] },
  },
  main: { kind: "view", view: agentSettingsView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
