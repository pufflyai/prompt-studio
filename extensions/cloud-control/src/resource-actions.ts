import { extendResourceKind, type ResourceKindExtension, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { stopDeployedWorkspace } from "./deployed-machine";
import { openDeployedPreview } from "./deployed-preview";
import { deleteDeployedMachine } from "./deployed-selection";
import { machineLifecycleActions } from "./machine-lifecycle-actions";
import { connectMachineRow } from "./table-commands";
import { previewWorkspace } from "./testing/workspace-preview";

export const workspaceActions = extendResourceKind({
  kind: workbenchResourceKinds.workspace,
  actions: [
    {
      command: previewWorkspace.ref,
      icon: "play",
      when: {
        metadata: { workspaceReadOnly: false, workspaceExecutionKind: "local", workspaceProviderState: "ready" },
      },
    },
  ],
});

// The commands below import their resource kinds, so the extension adds these actions to the kinds.
export const machineActions: ResourceKindExtension["actions"] = [
  { command: connectMachineRow.ref, icon: "messages-square", when: { metadata: { canConnect: true } } },
  { command: machineLifecycleActions.relaunch.ref, icon: "rotate-cw" },
  { command: machineLifecycleActions.resume.ref, icon: "play", when: { metadata: { canResume: true } } },
];
export const deployedMachineActions: ResourceKindExtension["actions"] = [
  { command: openDeployedPreview.ref, icon: "external-link", when: { metadata: { canOpenPreview: true } } },
  { command: deleteDeployedMachine.ref, icon: "trash-2" },
  { command: stopDeployedWorkspace.ref, icon: "square", when: { metadata: { canStop: true } } },
];
