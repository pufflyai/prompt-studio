import type { ViewContribution } from "@pstdio/sdk/extensions";
import { workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { Action, renderView } from "@pstdio/sdk/extensions/components";
import { stopDeployedWorkspace } from "./deployed-machine";
import { openDeployedPreview } from "./deployed-preview";
import { deleteDeployedMachine } from "./deployed-selection";
import { machineLifecycleActions } from "./machine-lifecycle-actions";
import { deployedMachineKind, machineKind } from "./resources";
import { connectMachineRow } from "./table-commands";
import { previewWorkspace } from "./testing/workspace-preview";

export const renderWorkspaces = <V extends ViewContribution>(source: V) =>
  renderView(source, (body) => (
    <>
      <Action
        command={previewWorkspace.ref}
        subject={workbenchResourceKinds.workspace}
        icon="play"
        when={{
          metadata: { workspaceReadOnly: false, workspaceExecutionKind: "local", workspaceProviderState: "ready" },
        }}
      />

      {body}
    </>
  ));
export const renderDeployments = <V extends ViewContribution>(source: V) =>
  renderView(source, (body) => (
    <>
      <Action
        subject={deployedMachineKind.ref}
        command={openDeployedPreview.ref}
        icon="external-link"
        when={{ metadata: { canOpenPreview: true } }}
      />
      <Action subject={deployedMachineKind.ref} command={deleteDeployedMachine.ref} icon="trash-2" />
      <Action
        subject={deployedMachineKind.ref}
        command={stopDeployedWorkspace.ref}
        icon="square"
        when={{ metadata: { canStop: true } }}
      />

      {body}
    </>
  ));
export const renderMachines = <V extends ViewContribution>(source: V) =>
  renderView(source, (body) => (
    <>
      <Action
        subject={machineKind.ref}
        command={connectMachineRow.ref}
        icon="messages-square"
        when={{ metadata: { canConnect: true } }}
      />
      <Action subject={machineKind.ref} command={machineLifecycleActions.relaunch.ref} icon="rotate-cw" />
      <Action
        subject={machineKind.ref}
        command={machineLifecycleActions.resume.ref}
        icon="play"
        when={{ metadata: { canResume: true } }}
      />
      {body}
    </>
  ));
