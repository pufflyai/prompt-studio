import type { ExtensionContextBase, ResourceRef } from "@pstdio/sdk/extensions";
import { cloudSlot, writeCloud } from "./cloud-records";
import { usesCloudAccount, type WorkspaceAccess, workspaceAccountKey, workspaceSignIn } from "./deployed-controller";
import { cloudMachineResourceId } from "./lab-navigation";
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
    id: account ? cloudMachineResourceId(account, machineId) : machineId,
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
      ...(usesCloudAccount(access) &&
        machine.metadata?.purpose === "pstdio-preview" &&
        !isTerminal(machine) &&
        machine.state !== "terminating" && { projectPreview: true }),
      canStop: !isTerminal(machine) && machine.state !== "terminating",
      canOpenPreview: canOpenDeployedPreview(machine, usesCloudAccount(access)),
      expectedCloudSignIn: workspaceSignIn(access),
    },
  } satisfies ResourceRef;
}

// Scope the last operation failure to the machine's account-specific resource ID.
type MachineOperation = "stop" | "remove";
const actionRecord = (ctx: Pick<ExtensionContextBase, "storage">, id: string) =>
  cloudSlot(ctx.storage, "settings", `machine-action-error:${id}`);
export const machineActionReason = async (
  ctx: Pick<ExtensionContextBase, "storage">,
  id: string,
  machine: ControllerMachine,
) => {
  const current = await actionRecord(ctx, id);
  const operation = current.row?.value.value;
  let failure: string | undefined;
  if (operation === "remove") failure = "Could not remove this workspace.";
  if (operation === "stop" && !isTerminal(machine)) failure = "Could not confirm workspace shutdown.";
  return [machine.reason_code, failure].filter(Boolean).join(" ");
};
export const recordMachineAction = async (
  ctx: Pick<ExtensionContextBase, "storage" | "events" | "logger">,
  id: string,
  operation: MachineOperation | null,
) => {
  try {
    const slot = await actionRecord(ctx, id);
    if (!operation && !slot.row?.value.value) return;
    await writeCloud(slot, operation ? { value: operation } : {});
  } catch {
    ctx.logger.warn("Could not update machine action state.", { id });
  }
  await ctx.events.emit(changed, {}).catch(() => ctx.logger.warn("Could not refresh machine state.", { id }));
};
