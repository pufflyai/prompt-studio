import type { ViewContribution } from "@pstdio/sdk/extensions";
import { l10n, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { Action, Live, NavigationAction, renderView, Section } from "@pstdio/sdk/extensions/components";
import { refresh } from "./commands";
import { stopDeployedWorkspace } from "./deployed-machine";
import { openDeployedPreview } from "./deployed-preview";
import { deleteDeployedMachine } from "./deployed-selection";
import { deployedMachineId, workspaceMutationSignIn } from "./lab-navigation";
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

export const renderMachine = <V extends ViewContribution>(view: V) =>
  renderView(view, (body) => (
    <>
      <Live>
        {(_ctx, { renderer }) => {
          const machineId = deployedMachineId(renderer.resource?.id);
          const expectedCloudSignIn = workspaceMutationSignIn(renderer.resource);
          const metadata = renderer.resource?.metadata;
          const hasPreview = metadata?.projectPreview === true || metadata?.canOpenPreview === true;
          return (
            <Section id="actions">
              {hasPreview && renderer.resource?.id ? (
                <NavigationAction
                  id="preview"
                  label={openDeployedPreview.title}
                  icon="external-link"
                  action={{
                    kind: "command",
                    target: { command: openDeployedPreview.ref, params: { machineId: renderer.resource.id } },
                  }}
                />
              ) : null}
              {metadata?.canStop === true && machineId ? (
                <NavigationAction
                  id="stop"
                  label={l10n("cloud-workspaces.stop-workspace", "Shut down workspace")}
                  icon="square"
                  action={{
                    kind: "command",
                    target: {
                      command: stopDeployedWorkspace.ref,
                      params: { machineId, ...(expectedCloudSignIn && { expectedCloudSignIn }) },
                    },
                  }}
                />
              ) : null}
              <NavigationAction
                id="refresh"
                label={l10n("cloud-workspaces.refresh", "Refresh")}
                action={{ kind: "command", target: { command: refresh.ref } }}
              />
            </Section>
          );
        }}
      </Live>
      <Action subject="view" command={deleteDeployedMachine.ref} icon="trash-2" />
      {body}
    </>
  ));
