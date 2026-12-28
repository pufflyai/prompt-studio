import {
  commandEvent,
  defineExtension,
  defineHook,
  defineKeybinding,
  defineSchedule,
  defineSkill,
  l10n,
  packageAsset,
} from "@pstdio/sdk/extensions";
import { catalogView } from "./src/catalog-view";
import { commandFailureDetails } from "./src/command-diagnostics";
import { commands } from "./src/commands";
import { deployedConnection, deployedSettings } from "./src/deployed-controller";
import { listExtensions, listUsers, psxView, usersView } from "./src/deployed-directory";
import { acknowledgeDeployedLaunch, deployedTemplateChoices, launchDeployedWorkspace } from "./src/deployed-launch";
import {
  deployedMachineLogs,
  deployedMachinePage,
  deployedTestOutputView,
  deployedWorkspaceLogsView,
  openDeployedMachine,
  stopDeployedWorkspace,
  stopDeployedWorkspaceWorker,
} from "./src/deployed-machine";
import { deployedMachinesCommands } from "./src/deployed-machines-commands";
import { openDeployedPreview } from "./src/deployed-preview";
import { deployedSelectionCommands } from "./src/deployed-selection";
import { deployedMachinesView, deployedTemplatesView, openDeployed, readDeployed } from "./src/deployed-workbench";
import { launchInstance } from "./src/instance-commands";
import { launchMachine } from "./src/machine-commands";
import { relaunchMachine, resumeMachine } from "./src/machine-lifecycle";
import { machineLifecycleActions } from "./src/machine-lifecycle-actions";
import { watchMachine } from "./src/machine-watch";
import { createMachineProvider } from "./src/machines";
import { machinesView, templatesView, workspacesView } from "./src/native-tables";
import { commands as relayCommands } from "./src/relay/commands";
import { deployedInstanceKind, deployedMachineKind, instanceKind, machineKind, templateKind } from "./src/resources";
import { renderDeployments, renderMachine, renderMachines, renderWorkspaces } from "./src/rich-views";
import { selectionCommands } from "./src/selection-commands";
import { tableCommands } from "./src/table-commands";
import { deleteTemplateRow, openCatalog, saveTemplate, viewTemplateRow } from "./src/template-commands";
import { templateFileView, templatePage } from "./src/template-view";
import { createBranchTemplate, openPromptStudio, runPromptStudio } from "./src/testing/branch-commands";
import { commands as testingCommands } from "./src/testing/commands";
import { templatePublisher, connection as testRunnerConnection } from "./src/testing/connection";
import { recoverEnvironmentCleanup } from "./src/testing/environment-cleanup";
import { previewRunIndex } from "./src/testing/preview-record";
import {
  linkPreview,
  openPreviewResource,
  previewKind,
  previewResources,
  resolvePreviews,
} from "./src/testing/previews";
import { runRecoveryIndex } from "./src/testing/run-recovery";
import { settingsSchema as testingSettings } from "./src/testing/settings";
import { previewWorkspace } from "./src/testing/workspace-preview";
import {
  catalogPage,
  cloudDevicesView,
  cloudLogsView,
  deployedPage,
  instancePage,
  instancesPage,
  navigation,
  relayMonitoringView,
  renderInstances,
} from "./src/workbench";
import { workspaceHistoryCommands } from "./src/workspace-history-view";
import { monitoringCommands } from "./src/workspace-monitoring-commands";
import { workspaceMonitoringDetailView, workspaceMonitoringView } from "./src/workspace-monitoring-view";
import { openCloudWorkspace } from "./src/workspaces-commands";

const workspaceCommands = [
  previewWorkspace,
  linkPreview,
  resolvePreviews,
  openPreviewResource,
  ...commands,
  ...testingCommands,
  createBranchTemplate,
  runPromptStudio,
  openPromptStudio,
  openDeployed,
  readDeployed,
  listExtensions,
  listUsers,
  ...Object.values(workspaceHistoryCommands),
  ...Object.values(monitoringCommands),
  ...Object.values(relayCommands),
  ...Object.values(deployedMachinesCommands),
  openCloudWorkspace,
  openDeployedMachine,
  openDeployedPreview,
  ...deployedSelectionCommands,
  deployedTemplateChoices,
  launchDeployedWorkspace,
  acknowledgeDeployedLaunch,
  stopDeployedWorkspace,
  stopDeployedWorkspaceWorker,
  deployedMachineLogs,
  ...tableCommands,
  ...Object.values(selectionCommands),
  deleteTemplateRow,
  viewTemplateRow,
  openCatalog,
  relaunchMachine,
  resumeMachine,
  ...Object.values(machineLifecycleActions),
  watchMachine,
];

export default defineExtension({
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
  skills: [
    defineSkill({
      id: "run-cloud-tests",
      title: l10n("cloud-workspaces.tests.title", "Run cloud tests"),
      description: l10n(
        "cloud-workspaces.tests.description",
        "Run branch tests on the deployed PocketCoder controller and collect logs.",
      ),
      source: packageAsset("./skills/run-cloud-tests", import.meta.url),
    }),
    defineSkill({
      id: "create-cloud-preview-template",
      title: l10n("cloud-workspaces.preview-template.title", "Create a Cloud preview template"),
      description: l10n(
        "cloud-workspaces.preview-template.description",
        "Configure a project's web app for Run preview in Prompt Studio Cloud.",
      ),
      source: packageAsset("./skills/create-cloud-preview-template", import.meta.url),
    }),
    defineSkill({
      id: "launch-cloud-demo",
      title: l10n("cloud-workspaces.demo.title", "Launch a cloud demo"),
      description: l10n(
        "cloud-workspaces.demo.description",
        "Run and verify a signed-in Cloud preview of a project workspace or Git revision.",
      ),
      source: packageAsset("./skills/launch-cloud-demo", import.meta.url),
    }),
  ],
  settings: {
    properties: {
      ...deployedSettings,
      ...testingSettings,
    },
  },
  storageIndexes: [runRecoveryIndex, previewRunIndex],
  connections: [deployedConnection, testRunnerConnection, templatePublisher],
  schedules: [
    defineSchedule({
      id: "resume-environment-cleanup",
      title: recoverEnvironmentCleanup.title,
      schedule: "* * * * *",
      command: recoverEnvironmentCleanup.ref,
    }),
  ],
  commands: workspaceCommands,
  hooks: workspaceCommands.flatMap(({ id }) =>
    (["failed", "rejected"] as const).map((phase) =>
      defineHook({
        id: `log-${phase}-${id}`,
        event: commandEvent<typeof phase, Record<string, unknown>>({ kind: "command", id }, phase),
        run(ctx, event) {
          ctx.logger.error(`Cloud workspace command ${phase}`, {
            commandId: event.commandId,
            invocationId: event.invocationId,
            projectId: ctx.projectId,
            code: event.code ?? (phase === "failed" ? "handler_threw" : "command_rejected"),
            ...commandFailureDetails(id, event),
          });
        },
      }),
    ),
  ),
  workspaceTypes: [createMachineProvider()],
  resourceKinds: [instanceKind, deployedInstanceKind, machineKind, templateKind, deployedMachineKind, previewKind],
  commandPaletteResources: [previewResources],
  views: [
    renderWorkspaces(workspacesView),
    cloudDevicesView,
    cloudLogsView,
    relayMonitoringView,
    renderInstances(templatesView),
    renderInstances(renderMachines(machinesView)),
    catalogView,
    templateFileView,
    renderDeployments(deployedMachinesView),
    deployedTemplatesView,
    psxView,
    usersView,
    renderMachine(deployedTestOutputView),
    renderMachine(deployedWorkspaceLogsView),
    workspaceMonitoringView,
    renderMachine(workspaceMonitoringDetailView),
  ],
  pages: [instancesPage, instancePage, deployedPage, deployedMachinePage, catalogPage, templatePage],
  navigationItems: [navigation],
  keybindings: [
    defineKeybinding({ id: "go-cloud-workspaces", layer: "go", key: "C", sticky: true, action: navigation.action }),
    defineKeybinding({
      id: "create-instance",
      layer: "create",
      key: instanceKind.ref.id[0]!.toUpperCase(),
      action: { kind: "command", target: { command: launchInstance.ref } },
    }),
    defineKeybinding({
      id: "create-machine",
      layer: "create",
      key: machineKind.ref.id[0]!.toUpperCase(),
      action: { kind: "command", target: { command: launchMachine.ref } },
    }),
    defineKeybinding({
      id: "create-template",
      layer: "create",
      key: templateKind.ref.id[0]!.toUpperCase(),
      action: { kind: "command", target: { command: saveTemplate.ref } },
    }),
    defineKeybinding({
      id: "create-deployed-machine",
      layer: "create",
      key: deployedMachineKind.ref.id[0]!.toUpperCase(),
      action: { kind: "command", target: { command: launchDeployedWorkspace.ref } },
    }),
  ],
});
