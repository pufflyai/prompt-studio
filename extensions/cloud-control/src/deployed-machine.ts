import {
  accountEvents,
  defineCommand,
  definePage,
  type Localizable,
  l10n,
  type PlacementTabPresentation,
  params,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { refresh } from "./commands";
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
import { openDeployedPreview } from "./deployed-preview";
import {
  deployedInstanceTarget,
  deployedMachineId,
  deployedMachinePageRef,
  deployedPageRef,
  selectedWorkspaceSignIn,
  workspaceMutationSignIn,
} from "./lab-navigation";
import { type ControllerMachine, isTerminal, machinePath } from "./machines";
import { filePresentation } from "./presentations";
import { changed, deployedMachineActionsSlot, deployedMachineKind } from "./resources";
import { monitoringRangeParam } from "./workspace-monitoring-range";
import { workspaceMonitoringDetailView } from "./workspace-monitoring-view";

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
  menus: [{ slot: deployedMachineActionsSlot, icon: "square", when: { metadata: { canStop: true } } }],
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
  return defineComponentView({
    id,
    title,
    icon: "file",
    presentation: filePresentation,
    source: {
      refreshEvents: [changed, accountEvents.changed],
      async load(ctx, { renderer }) {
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
      },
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

const machineTab = (label: Localizable<string>) =>
  ({
    query(_ctx, { renderer }) {
      const machineId = deployedMachineId(renderer.resource?.id);
      const expectedCloudSignIn = workspaceMutationSignIn(renderer.resource);
      return {
        label,
        menu: [
          {
            id: "actions",
            rows: [
              ...(renderer.resource?.metadata?.projectPreview === true && renderer.resource.id
                ? [
                    {
                      id: "preview",
                      label: openDeployedPreview.title,
                      icon: "external-link",
                      action: {
                        kind: "command" as const,
                        target: { command: openDeployedPreview.ref, params: { machineId: renderer.resource.id } },
                      },
                    },
                  ]
                : []),
              ...(renderer.resource?.metadata?.canStop === true && machineId
                ? [
                    {
                      id: "stop",
                      label: l10n("cloud-workspaces.stop-workspace", "Shut down workspace"),
                      icon: "square",
                      action: {
                        kind: "command" as const,
                        target: {
                          command: stopDeployedWorkspace.ref,
                          params: { machineId, ...(expectedCloudSignIn && { expectedCloudSignIn }) },
                        },
                      },
                    },
                  ]
                : []),
              {
                id: "refresh",
                label: l10n("cloud-workspaces.refresh", "Refresh"),
                action: { kind: "command" as const, target: { command: refresh.ref } },
              },
            ],
          },
        ],
      };
    },
  }) satisfies PlacementTabPresentation;

export const deployedMachinePage = definePage({
  id: "deployed-machine",
  title: l10n("cloud-workspaces.deployed-workspace", "Deployed workspace"),
  icon: "bot",
  path: "cloud-control-deployed-machine",
  mode: workbenchModes.project,
  parent: deployedPageRef,
  resource: { kinds: [deployedMachineKind.ref] },
  params: { "monitoring-range": monitoringRangeParam },
  main: { kind: "panels", landing: "output" },
  slots: [
    {
      id: "output",
      region: "main",
      order: 0,
      tab: machineTab(l10n("cloud-workspaces.test-output", "Test output")),
      item: { kind: "view", view: deployedTestOutputView.ref, presence: "open" },
    },
    {
      id: "logs",
      region: "main",
      order: 1,
      tab: machineTab(l10n("cloud-workspaces.workspace-logs", "Workspace logs")),
      item: { kind: "view", view: deployedWorkspaceLogsView.ref, presence: "open" },
    },
    {
      id: "monitoring",
      region: "main",
      order: 2,
      tab: machineTab(l10n("cloud-workspaces.monitoring", "Monitoring")),
      item: { kind: "view", view: workspaceMonitoringDetailView.ref, presence: "open" },
    },
  ],
});
