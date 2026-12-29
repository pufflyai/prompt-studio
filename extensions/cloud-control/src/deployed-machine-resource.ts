import type { ExtensionContextBase, ResourceRef } from "@pstdio/sdk/extensions";
import { usesCloudAccount, type WorkspaceAccess, workspaceAccountKey, workspaceSignIn } from "./deployed-controller";
import { cloudMachineResourceId, runnerMachineResourceId } from "./lab-navigation";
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
  const connectionId = "runner" in access ? runnerMachineResourceId(machineId) : machineId;
  return {
    type: deployedMachineKind.id,
    extensionId: ctx.extensionId,
    projectId: ctx.projectId,
    id: account ? cloudMachineResourceId(account, machineId) : connectionId,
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
  ctx.storage.records.id(`machine-action-error:${id}`);
export const machineActionReason = async (
  ctx: Pick<ExtensionContextBase, "storage">,
  id: string,
  machine: ControllerMachine,
) => {
  const current = await ctx.storage.records.read(actionRecord(ctx, id));
  const operation = current.deleted ? undefined : current.value;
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
    const records = ctx.storage.records;
    const recordId = actionRecord(ctx, id);
    const current = await records.read(recordId);
    if (!operation && (current.deleted || current.value == null)) return;
    const edit = { recordId, expectedRevision: current.revision };
    await records.commit({
      operationId: crypto.randomUUID(),
      edits: [operation ? { ...edit, replace: operation, deleted: false } : { ...edit, deleted: true }],
    });
  } catch {
    ctx.logger.warn("Could not update machine action state.", { id });
  }
  await ctx.events.emit(changed, {}).catch(() => ctx.logger.warn("Could not refresh machine state.", { id }));
};
