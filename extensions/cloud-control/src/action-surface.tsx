import { workbenchResourceKinds, workspaceSlots } from "@pstdio/sdk/extensions";
import { Action, composeSurface, ResourceActions } from "@pstdio/sdk/extensions/components";
import { stopDeployedWorkspace } from "./deployed-machine";
import { openDeployedPreview } from "./deployed-preview";
import { deleteDeployedMachine } from "./deployed-selection";
import { machineLifecycleActions } from "./machine-lifecycle-actions";
import { deployedMachineKind, machineKind } from "./resources";
import { connectMachineRow } from "./table-commands";
import { previewWorkspace } from "./testing/workspace-preview";

export const surface = composeSurface(
  <>
    <ResourceActions resource={machineKind.ref} id="actions" placement="context-menu" access="owner">
      <Action command={machineLifecycleActions.relaunch.ref} icon="rotate-cw" />
      <Action command={machineLifecycleActions.resume.ref} icon="play" when={{ metadata: { canResume: true } }} />
      <Action command={connectMachineRow.ref} icon="messages-square" when={{ metadata: { canConnect: true } }} />
    </ResourceActions>
    <ResourceActions resource={deployedMachineKind.ref} id="actions" placement="context-menu" access="owner">
      <Action command={deleteDeployedMachine.ref} icon="trash-2" />
      <Action command={openDeployedPreview.ref} icon="external-link" when={{ metadata: { canOpenPreview: true } }} />
      <Action command={stopDeployedWorkspace.ref} icon="square" when={{ metadata: { canStop: true } }} />
    </ResourceActions>
    <Action
      command={previewWorkspace.ref}
      slot={workspaceSlots.headerOverflow}
      icon="play"
      when={{
        resourceType: [workbenchResourceKinds.workspace],
        metadata: { workspaceReadOnly: false, workspaceExecutionKind: "local", workspaceProviderState: "ready" },
      }}
    />
  </>,
);
