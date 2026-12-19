import {
  definePage,
  defineResourceKind,
  defineView,
  l10n,
  packageAsset,
  type ResourceRef,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { activityPageReference } from "./navigation";
export const agentContextKind = "persistent-agent-context";
export const agentContextResource = defineResourceKind({
  id: agentContextKind,
  label: l10n("agents.context", "Context"),
});

export const agentActivityView = defineView({
  id: "agent-activity",
  title: l10n("agents.activity", "Activity"),
  body: {
    kind: "webview",
    entry: packageAsset("./ui/activity-entry.tsx", import.meta.url),
    capabilities: [
      "commands.execute",
      "navigation.open",
      "page.params.update",
      "files.upload",
      "harnesses.read",
      "files.delete",
      "editing.session",
    ],
  },
});

export const agentSettingsView = defineView({
  id: "agent-settings-content",
  title: l10n("agents.context", "Context"),
  body: {
    kind: "webview",
    entry: packageAsset("./ui/settings-entry.tsx", import.meta.url),
    capabilities: ["commands.execute", "navigation.open", "editing.session"],
  },
});

export const agentSettingsPage = definePage({
  id: "agent-settings",
  title: l10n("agents.context", "Context"),
  path: "settings",
  mode: workbenchModes.project,
  parent: activityPageReference,
  resource: { kinds: [{ kind: "resource-kind", id: agentContextKind }] },
  params: {
    "context-agent": { type: "string" },
    "settings-tab": { type: "string", default: "instructions", values: ["instructions", "memory", "routines"] },
  },
  main: { kind: "view", view: agentSettingsView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

export const settingsSections = [
  { id: "instructions", label: l10n("agents.identity", "Instructions"), icon: "file-text" },
  { id: "memory", label: l10n("agents.memories", "Memories"), icon: "brain" },
  { id: "routines", label: l10n("routines.title", "Routines"), icon: "clock" },
] as const;

export function settingsTarget(agent: ResourceRef, section: (typeof settingsSections)[number]["id"]) {
  const label = settingsSections.find(({ id }) => id === section)?.label.default ?? section;
  return {
    kind: "page" as const,
    page: agentSettingsPage.ref,
    resource: { ...agent, type: agentContextKind, id: `${agent.id}:${section}`, label },
    params: { "settings-tab": section, "context-agent": agent.id },
  };
}
