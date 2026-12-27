import { defineResourceKind, eventRef, l10n } from "@pstdio/sdk/extensions";

export const instanceKind = defineResourceKind({
  id: "instance",
  label: l10n("cloud-workspaces.pocketcoder-instance", "PocketCoder instance"),
  icon: "server",
});
export const deployedInstanceKind = defineResourceKind({
  id: "deployed-instance",
  label: l10n("cloud-workspaces.cloud-workspace", "Cloud workspace"),
  icon: "cloud",
});
export const machineKind = defineResourceKind({
  id: "machine",
  label: l10n("cloud-workspaces.pocketcoder-machine", "PocketCoder machine"),
  icon: "bot",
});
export const deployedMachineKind = defineResourceKind({
  id: "deployed-machine",
  label: l10n("cloud-workspaces.deployed-workspace", "Deployed workspace"),
  icon: "bot",
});
export const changed = eventRef({ extensionId: "pstdio.cloud-control", id: "changed" });
export const templateKind = defineResourceKind({
  id: "template",
  label: l10n("cloud-workspaces.agent-template", "Agent template"),
  icon: "package",
});
