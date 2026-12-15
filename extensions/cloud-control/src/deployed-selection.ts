import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import {
  expectedCloudSignInParam,
  getDeployed,
  type WorkspaceAccess,
  workspaceAccess,
  workspaceAccountKey,
  workspaceSignIn,
} from "./deployed-controller";
import { stopDeployedWorkspaceWorker } from "./deployed-machine";
import { deployedMachineIdentity, recordMachineAction } from "./deployed-machine-resource";
import { deployedMachineId, workspaceMutationSignIn } from "./lab-navigation";
import { type ControllerMachine, isTerminal, machinePath } from "./machines";
import { changed, deployedMachineActionsSlot, deployedMachineKind } from "./resources";

export function dismissedDeployedMachineKey(id: string, access?: WorkspaceAccess) {
  const account = access ? workspaceAccountKey(access) : null;
  return account ? `dismissed-deployed-machine:${account}:${id}` : `dismissed-deployed-machine:${id}`;
}

async function dismissMachine(
  ctx: CommandContext,
  target: ReturnType<typeof deployedMachineIdentity>,
  recordId: string,
  existing: Awaited<ReturnType<CommandContext["storage"]["records"]["read"]>>,
) {
  const records = ctx.storage.records;
  const checkSuperseded = async () => {
    const current = await records.read(recordId);
    if (!current.deleted && current.value === true) return false;
    throw new Error("Machine removal was superseded");
  };
  const operationId = crypto.randomUUID();
  // The operation ID marks a retryable claim. Only true means link cleanup finished.
  const saved = await records.commit({
    operationId,
    edits: [{ recordId, expectedRevision: existing.revision, replace: operationId, deleted: false }],
  });
  if (saved.state === "refused" || saved.state === "needs-attention")
    throw new Error(saved.reason ?? "Cannot save dismissal");
  const claim = await records.read(recordId);
  if (claim.value !== operationId) return checkSuperseded();
  try {
    await ctx.resources.removed(target);
    const completed = await records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [{ recordId, expectedRevision: claim.revision, replace: true }],
    });
    if (!completed) return checkSuperseded();
    if (completed.state === "refused" || completed.state === "needs-attention")
      throw new Error(completed.reason ?? "Cannot complete dismissal");
  } catch (error) {
    await records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [{ recordId, expectedRevision: claim.revision, deleted: true }],
    });
    throw error;
  }
  return true;
}

export const deployedSelectionWorker = defineCommand({
  id: "deployed.machines-selected-worker",
  title: l10n("cloud-workspaces.update-selected-machines-in-background", "Update selected machines in background"),
  automation: true,
  params: {
    expectedCloudSignIn: expectedCloudSignInParam,
    rowIds: params.list({ label: l10n("cloud-workspaces.selected-machines", "Selected machines"), required: true }),
    remove: params.boolean({
      label: l10n("cloud-workspaces.remove-from-cloud-workspaces", "Remove from Cloud Workspaces"),
      default: false,
    }),
  },
  async run(ctx, { rowIds, remove, expectedCloudSignIn }) {
    const access = await workspaceAccess(ctx, expectedCloudSignIn ?? null);
    const results = await Promise.allSettled(
      rowIds.map(async (machineId) => {
        const target = deployedMachineIdentity(ctx, machineId, access);
        try {
          const key = dismissedDeployedMachineKey(machineId, access);
          const records = ctx.storage.records;
          const recordId = records.id(key);
          const existing = remove ? await records.read(recordId) : undefined;
          if (existing && !existing.deleted && existing.value === true) return;
          const machine = await getDeployed<ControllerMachine>(access, machinePath(machineId), ctx.signal);
          if (!isTerminal(machine)) await stopDeployedWorkspaceWorker.run(ctx, { machineId, expectedCloudSignIn });
          if (existing && !(await dismissMachine(ctx, target, recordId, existing))) return;
          await recordMachineAction(ctx, target.id, null);
          await ctx.events.emit(changed, {});
        } catch (error) {
          if (!ctx.signal.aborted) await recordMachineAction(ctx, target.id, remove ? "remove" : "stop");
          throw error;
        }
      }),
    );
    const failures = results.flatMap((result, index) =>
      result.status === "rejected"
        ? [`${rowIds[index]}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`]
        : [],
    );
    if (failures.length) {
      const message = `${failures.length} of ${rowIds.length} selected machines failed.\n${failures.join("\n")}`;
      throw new Error(message);
    }
    return { rowIds, removed: Boolean(remove) };
  },
});

async function queueSelection(ctx: CommandContext, rowIds: string[], remove: boolean) {
  const ids = [...new Set(rowIds)];
  if (!ids.length) throw new Error("Select at least one machine.");
  const access = await workspaceAccess(ctx, workspaceMutationSignIn(ctx.resource));
  const run = await ctx.automation.enqueue({
    command: deployedSelectionWorker.ref,
    input: { params: { rowIds: ids, remove, expectedCloudSignIn: workspaceSignIn(access) } },
    key: `deployed-selection:${crypto.randomUUID()}`,
  });
  return { rowIds: ids, runId: run.id };
}

export const deleteDeployedMachine = defineCommand({
  id: "deployed.machine-delete",
  title: l10n("cloud-workspaces.delete-machine", "Delete machine"),
  mutating: true,
  menus: [{ slot: deployedMachineActionsSlot, icon: "trash-2" }],
  params: {
    confirmed: params.boolean({ label: l10n("cloud-workspaces.confirm-delete", "Confirm delete"), default: false }),
  },
  confirmation: {
    kind: "delete",
    confirmedParam: "confirmed",
    description: l10n(
      "cloud-workspaces.this-stops-the-machine-and-removes-its-row-from-cloud-workspaces",
      "This stops the machine and removes its row from Cloud Workspaces.",
    ),
    buttonLabel: l10n("cloud-workspaces.delete-machine", "Delete machine"),
  },
  async run(ctx, { confirmed }) {
    if (ctx.resource?.type !== deployedMachineKind.id) throw new Error("Choose a deployed machine.");
    if (!confirmed) throw new Error("Confirm that you want to delete this machine.");
    return queueSelection(ctx, [deployedMachineId(ctx.resource.id)!], true);
  },
});

export const deployedSelectionCommands = [deployedSelectionWorker, deleteDeployedMachine];
