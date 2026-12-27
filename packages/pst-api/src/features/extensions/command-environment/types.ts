import type { ExtensionProjectContext } from "pst-api-contracts/extension-kernel";
import type { RuntimeArtifactMount, RuntimeExtensionSettingRecord } from "pst-extensions";
import type { runWorkspaceProvisioning } from "../../workspaces/provision-coordinator";
import type { deleteProviderBackedWorkspace } from "../../workspaces/workspace-provider-lifecycle";
import type { fireExtensionEventAsync } from "../extension-event-runtime";
import type { EnabledExtensionSource } from "../project-extension-runtime-snapshot";

export type EnabledSource = EnabledExtensionSource;

export type CommandEnvironmentRuntimeDeps = {
  runWorkspaceProvisioning: typeof runWorkspaceProvisioning;
  deleteProviderBackedWorkspace?: typeof deleteProviderBackedWorkspace;
  fireExtensionEventAsync?: typeof fireExtensionEventAsync;
};

export const findEnabledSource = (enabledSources: EnabledSource[], extensionId: string) =>
  enabledSources.find(({ installedSource }) => installedSource.extension_id === extensionId);

export type CommandEnvironmentInput = {
  ownerApproval?: boolean;
  protectInputs?: boolean;
  invocationAuthority?: import("pst-api-contracts/extension-kernel").InvocationAuthority;
  artifactMounts?: RuntimeArtifactMount[];
  extensionId: string;
  eventId?: string;
  name: string;
  project: ExtensionProjectContext;
  projectId: string;
  runId?: string;
  scheduleOccurrence?: string;
  resourceLinksReadOnly?: boolean;
  settings?: RuntimeExtensionSettingRecord[];
  workspaceDir?: string;
  workspaceId?: string;
  workbenchOrigin?: import("pst-api-contracts").WorkbenchOrigin;
};
