import { type CommandRef, l10n, type ResourceRef } from "@pstdio/sdk/extensions";
import { ActionGroup, composeTabActions, NavigationAction } from "@pstdio/sdk/extensions/components";
import { refresh } from "./commands";
import { openDeployedPreview } from "./deployed-preview";
import { startInstance, stopInstance } from "./instance-commands";
import { removeInstance } from "./instance-removal";
import type { Instance } from "./instances";
import { labCommands } from "./lab-commands";
import { instancesPageRef } from "./lab-navigation";
export const instanceTabActions = (instances: Instance[], current?: string) =>
  composeTabActions(
    <>
      <ActionGroup id="instances" label={l10n("cloud-workspaces.pocketcoder-instances", "PocketCoder instances")}>
        {instances
          .filter((instance) => instance.state === "running" || instance.id === current)
          .sort((a, b) => Number(b.state === "running") - Number(a.state === "running"))
          .map((instance) => (
            <NavigationAction
              key={instance.id}
              id={instance.id}
              label={instance.state === "running" ? instance.name : `${instance.name} (stopped)`}
              icon="server"
              selected={instance.id === current}
              action={{
                kind: "command",
                target: { command: labCommands["lab.select"].ref, params: { instance: instance.id } },
              }}
            />
          ))}
      </ActionGroup>
      <ActionGroup id="manage">
        <NavigationAction
          id="browse"
          label={l10n("cloud-workspaces.manage-instances", "Manage instances")}
          icon="server"
          action={{ kind: "page", page: instancesPageRef }}
        />
        {current ? (
          <>
            <NavigationAction
              id="start"
              label={l10n("cloud-workspaces.start-instance", "Start instance")}
              icon="play"
              action={{ kind: "command", target: { command: startInstance.ref, params: { instanceId: current } } }}
            />
            <NavigationAction
              id="stop"
              label={l10n("cloud-workspaces.stop-instance", "Stop instance")}
              icon="square"
              action={{ kind: "command", target: { command: stopInstance.ref, params: { instanceId: current } } }}
            />
            {instances.find((instance) => instance.id === current)?.state === "stopped" && (
              <NavigationAction
                id="remove"
                label={l10n("cloud-workspaces.remove-instance", "Remove instance")}
                icon="trash-2"
                action={{ kind: "command", target: { command: removeInstance.ref, params: { instanceId: current } } }}
              />
            )}
          </>
        ) : null}
      </ActionGroup>
    </>,
  );

export const machineTabActions = (
  resource: ResourceRef | undefined,
  machineId: string | undefined,
  expectedCloudSignIn: string | undefined,
  stop: CommandRef,
) =>
  composeTabActions(
    <ActionGroup id="actions">
      {resource?.metadata?.projectPreview === true && resource.id ? (
        <NavigationAction
          id="preview"
          label={openDeployedPreview.title}
          icon="external-link"
          action={{ kind: "command", target: { command: openDeployedPreview.ref, params: { machineId: resource.id } } }}
        />
      ) : null}
      {resource?.metadata?.canStop === true && machineId ? (
        <NavigationAction
          id="stop"
          label={l10n("cloud-workspaces.stop-workspace", "Shut down workspace")}
          icon="square"
          action={{
            kind: "command",
            target: { command: stop, params: { machineId, ...(expectedCloudSignIn && { expectedCloudSignIn }) } },
          }}
        />
      ) : null}
      <NavigationAction
        id="refresh"
        label={l10n("cloud-workspaces.refresh", "Refresh")}
        action={{ kind: "command", target: { command: refresh.ref } }}
      />
    </ActionGroup>,
  );
