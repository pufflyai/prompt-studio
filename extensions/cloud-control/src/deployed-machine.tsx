import { accountEvents, defineCommand, defineView, type Localizable, l10n, params } from "@pstdio/sdk/extensions";
import { File } from "@pstdio/sdk/extensions/components";
import {
  cancelDeployedWorkspace,
  deployedName,
  expectedCloudSignInParam,
  getDeployed,
  workspaceAccess,
  workspaceSignIn,
  workspaceTargetAccess,
} from "./deployed-controller";
import { readTestOutput, readWorkspaceLogs } from "./deployed-machine-output";
import {
  deployedMachineIdentity,
  projectDeployedMachineResource,
  recordMachineAction,
} from "./deployed-machine-resource";
import {
  deployedInstanceTarget,
  deployedMachineId,
  deployedMachinePageRef,
  selectedWorkspaceSignIn,
  workspaceMutationSignIn,
} from "./lab-navigation";
import { type ControllerMachine, isTerminal, machinePath } from "./machines";
import { changed, deployedMachineKind } from "./resources";

export const openDeployedMachine = defineCommand({
  id: "deployed.machine-open",
  title: l10n("cloud-workspaces.open-deployed-workspace", "Open deployed workspace"),
  cli: true,
  params: {
    machineId: params.text({ label: l10n("cloud-workspaces.machine-id", "Machine ID"), resolvedFrom: "resource" }),
  },
  async run(ctx, input) {
    const machineId = deployedMachineId(input.machineId ?? ctx.resource?.id);
    if (!machineId) throw new Error("Choose a deployed machine.");
    const access = await workspaceAccess(ctx, selectedWorkspaceSignIn(ctx.resource, input.machineId));
    const [settings, machine] = await Promise.all([
      ctx.settings.all(),
      getDeployed<ControllerMachine>(access, machinePath(machineId), ctx.signal),
    ]);
    ctx.navigation.open({
      kind: "page",
      page: deployedMachinePageRef,
      resource: projectDeployedMachineResource(ctx, machine, access),
      parent: deployedInstanceTarget(ctx, deployedName(settings, access)),
    });
    return { machineId: machine.id };
  },
});

export const stopDeployedWorkspaceWorker = defineCommand({
  id: "deployed.machine-stop-worker",
  title: l10n("cloud-workspaces.stop-deployed-workspace-in-background", "Stop deployed workspace in background"),
  automation: true,
  params: {
    machineId: params.text({ label: l10n("cloud-workspaces.machine-id", "Machine ID"), required: true }),
    expectedCloudSignIn: expectedCloudSignInParam,
  },
  async run(ctx, { machineId, expectedCloudSignIn }) {
    let target: ReturnType<typeof deployedMachineIdentity> | undefined;
    try {
      // Existing queued jobs were created for the manually configured controller.
      const access = await workspaceAccess(ctx, expectedCloudSignIn ?? null);
      target = deployedMachineIdentity(ctx, machineId, access);
      let machine = await cancelDeployedWorkspace(access, machineId, ctx.signal);
      await ctx.events.emit(changed, {});
      while (!isTerminal(machine)) {
        const change = await getDeployed<{ workspace: ControllerMachine; changed: boolean }>(
          access,
          `${machinePath(machineId)}/changes?after=${machine.change_cursor}&wait=3`,
          ctx.signal,
        );
        machine = change.workspace;
        if (change.changed) await ctx.events.emit(changed, {});
      }
      await recordMachineAction(ctx, target.id, null);
      return { machineId, state: machine.state };
    } catch (error) {
      if (target && !ctx.signal.aborted) await recordMachineAction(ctx, target.id, "stop");
      throw error;
    }
  },
});

export const stopDeployedWorkspace = defineCommand({
  id: "deployed.machine-stop",
  cli: true,
  title: l10n("cloud-workspaces.stop-workspace", "Shut down workspace"),
  mutating: true,
  params: {
    machineId: params.text({ label: l10n("cloud-workspaces.machine-id", "Machine ID"), resolvedFrom: "resource" }),
    expectedCloudSignIn: expectedCloudSignInParam,
    confirmed: params.boolean({ label: l10n("cloud-workspaces.confirm-stop", "Confirm stop"), default: false }),
  },
  confirmation: {
    kind: "delete",
    confirmedParam: "confirmed",
    description: l10n(
      "cloud-workspaces.this-stops-the-workspace-and-any-app-or-test-running-inside-it",
      "This stops the workspace and any app or test running inside it.",
    ),
    buttonLabel: l10n("cloud-workspaces.stop-workspace", "Shut down workspace"),
  },
  async run(ctx, { machineId, confirmed, expectedCloudSignIn }) {
    const id = deployedMachineId(
      machineId ?? (ctx.resource?.type === deployedMachineKind.id ? ctx.resource.id : undefined),
    );
    if (!id) throw new Error("Choose a deployed workspace.");
    if (!confirmed) throw new Error("Confirm that you want to stop this workspace.");

    const access = await workspaceTargetAccess(
      ctx,
      selectedWorkspaceSignIn(ctx.resource, machineId),
      expectedCloudSignIn ?? workspaceMutationSignIn(ctx.resource),
    );
    const run = await ctx.automation.enqueue({
      command: stopDeployedWorkspaceWorker.ref,
      input: { params: { machineId: id, expectedCloudSignIn: workspaceSignIn(access) } },
      key: `deployed-stop:${id}:${crypto.randomUUID()}`,
    });
    return { machineId: id, runId: run.id };
  },
});

export const deployedMachineLogs = defineCommand({
  id: "deployed.logs",
  title: l10n("cloud-workspaces.read-deployed-workspace-logs", "Read deployed workspace logs"),
  cli: true,
  params: { machineId: params.text({ label: l10n("cloud-workspaces.machine-id", "Machine ID"), required: true }) },
  async run(ctx, { machineId }) {
    const id = deployedMachineId(machineId)!;
    const access = await workspaceAccess(ctx, selectedWorkspaceSignIn(undefined, machineId));
    const output = readWorkspaceLogs(access, id);
    const [testOutput, logs] = await Promise.all([readTestOutput(access, id, output), output]);
    return { machineId: id, testOutput, logs };
  },
});

function logView(id: string, title: Localizable<string>, read: typeof readTestOutput, empty: string) {
  return defineView({
    id,
    title,
    icon: "file",
    body: {
      kind: "composed",
      render: () => (
        <File
          refreshEvents={[changed, accountEvents.changed]}
          load={async (ctx, { renderer }) => {
            const machineId = deployedMachineId(renderer.resource?.id);
            if (!machineId) return { emptyState: { title: "Choose a deployed machine" } };
            const expected = selectedWorkspaceSignIn(renderer.resource);
            const changedSignIn = {
              emptyState: { title: "Cloud sign-in changed. Reopen this workspace to view its logs." },
            };
            const access = await workspaceAccess(ctx, expected).catch(() => undefined);
            if (!access) return changedSignIn;
            const signIn = workspaceSignIn(access);
            const content = await read(access, machineId);
            const current = await workspaceAccess(ctx, expected).catch(() => undefined);
            if (!current || signIn !== workspaceSignIn(current)) return changedSignIn;
            if (!content) return { emptyState: { title: empty } };
            return { fileName: `${id}.log`, mimeType: "text/plain", content, editable: false, textRenderer: "monaco" };
          }}
        />
      ),
    },
  });
}

export const deployedTestOutputView = logView(
  "test-output",
  l10n("cloud-workspaces.test-output", "Test output"),
  readTestOutput,
  "No test output yet",
);
export const deployedWorkspaceLogsView = logView(
  "workspace-logs",
  l10n("cloud-workspaces.workspace-logs", "Workspace logs"),
  readWorkspaceLogs,
  "No logs yet",
);
