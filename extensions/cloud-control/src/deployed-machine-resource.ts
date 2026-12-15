import type { ExtensionContextBase, ResourceRef } from "@pstdio/sdk/extensions";
import { usesCloudAccount, type WorkspaceAccess, workspaceAccountKey, workspaceSignIn } from "./deployed-controller";
import { type ControllerMachine, isTerminal } from "./machines";
import { changed, deployedMachineKind } from "./resources";

export function canOpenDeployedPreview(machine: ControllerMachine, cloudAccount = false) {
  if (cloudAccount) {
    const testOnly = machine.metadata?.purpose === "remote-testing" && !!machine.metadata.project_template;
    return machine.state === "ready" && !testOnly;
  }
  return (
    machine.state === "ready" &&
    machine.metadata?.purpose === "pstdio-preview" &&
    ["prompt-studio-preview", "prompt-studio-preview-branch"].includes(machine.template.name)
  );
}

export function deployedMachineIdentity(
  ctx: Pick<ExtensionContextBase, "extensionId" | "projectId">,
  machineId: string,
  access: WorkspaceAccess,
) {
  const account = workspaceAccountKey(access);
  return {
    type: deployedMachineKind.id,
    extensionId: ctx.extensionId,
    projectId: ctx.projectId,
    id: account ? `cloud.${account}.${machineId}` : machineId,
  };
}

export function projectDeployedMachineResource(
  ctx: Pick<ExtensionContextBase, "extensionId" | "projectId">,
  machine: ControllerMachine,
  access: WorkspaceAccess,
) {
  return {
    ...deployedMachineIdentity(ctx, machine.id, access),
    label: machine.external_id,
    icon: "bot",
    metadata: {
      canStop: !isTerminal(machine) && machine.state !== "terminating",
      canOpenPreview: canOpenDeployedPreview(machine, usesCloudAccount(access)),
      expectedCloudSignIn: workspaceSignIn(access),
    },
  } satisfies ResourceRef;
}

// Keep an account's last operation failure on its machine row, even after the command has returned.
export const machineActionErrorKey = (id: string) => "machine-action-error:" + id;
export const recordMachineAction = async (
  ctx: Pick<ExtensionContextBase, "storage" | "events" | "logger">,
  id: string,
  message: string | null,
) => {
  try {
    if (message) await ctx.storage.set(machineActionErrorKey(id), message);
    else await ctx.storage.delete(machineActionErrorKey(id));
    await ctx.events.emit(changed, {});
  } catch {
    ctx.logger.warn("Could not update machine action state.", { id });
  }
};
