import { accountEvents, defineView, l10n } from "@pstdio/sdk/extensions";
import { Action, Table } from "@pstdio/sdk/extensions/components";
import { refresh } from "./commands";
import { deployedConnection, deployedName, deployedStatus, workspaceAccess } from "./deployed-controller";
import { launchInstance } from "./instance-commands";
import { instancesFor } from "./instances";
import { deployedInstanceResource } from "./lab-navigation";
import { projectMachineRow, readyMachineCheckpoint } from "./machine-row";
import { ensureMachineWatch } from "./machine-watch";
import type { ControllerMachine } from "./machines";
import { changed, instanceKind } from "./resources";
import { instanceRowId, selectionCommands } from "./selection-commands";
import {
  deleteMachineRow,
  importSelectedTemplates,
  launchSelectedMachine,
  publishSelectedTemplate,
} from "./table-commands";
import { openCatalog, saveTemplate } from "./template-commands";
import { openCloudWorkspace } from "./workspaces-commands";

export const workspacesView = defineView({
  id: "workspaces",
  title: l10n("cloud-workspaces.workspaces", "Cloud workspaces"),
  icon: "cloud",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Table
          refreshEvents={[changed, accountEvents.changed]}
          emptyTitle={l10n("cloud-workspaces.no-cloud-workspaces", "No cloud workspaces")}
          emptyDescription={l10n(
            "cloud-workspaces.configure-the-deployed-controller-or-launch-a-local-instance",
            "Sign in to browse your cloud workspaces, or launch a local PocketCoder instance.",
          )}
          columns={[
            { id: "name", label: l10n("cloud-workspaces.workspace", "Workspace") },
            { id: "type", label: l10n("cloud-workspaces.type", "Type") },
            { id: "state", label: l10n("cloud-workspaces.state", "State") },
            { id: "connection", label: l10n("cloud-workspaces.connection", "Connection") },
            { id: "details", label: l10n("cloud-workspaces.details", "Details") },
          ]}
          onRowActivate={async (ctx, { row }) => {
            await ctx.commands.execute(openCloudWorkspace.ref, { params: { rowId: row.id } });
          }}
          query={async (ctx) => {
            const access = await workspaceAccess(ctx);
            const instances = instancesFor(ctx.projectId);
            const [settings, status, localInstances] = await Promise.all([
              ctx.settings.all(),
              deployedStatus(access),
              instances.list(),
            ]);
            const deployedWorkspace = {
              id: `deployed:${deployedConnection.id}`,
              resource: deployedInstanceResource(ctx, deployedName(settings, access)),
              values: {
                name: deployedName(settings, access),
                type: "Deployed",
                state: status.state,
                connection: status.state,
                details: status.error,
              },
            };
            const localRows = await Promise.all(
              localInstances.map(async (instance) => ({
                id: `local:${instance.id}`,
                resource: {
                  type: instanceKind.id,
                  extensionId: ctx.extensionId,
                  projectId: ctx.projectId,
                  id: instance.id,
                  label: instance.name,
                  icon: "server",
                },
                values: {
                  name: instance.name,
                  type: "Local",
                  state: instance.state,
                  connection: await instances.connection(instance.id),
                  details: instance.error || instance.url,
                },
              })),
            );
            return { rows: [deployedWorkspace, ...localRows] };
          }}
        />
        <Action
          subject="view"
          command={launchInstance.ref}
          label={l10n("cloud-workspaces.launch-instance", "Launch instance")}
          icon="plus"
        />
        <Action
          subject="view"
          command={openCatalog.ref}
          label={l10n("cloud-workspaces.template-catalog", "Template catalog")}
          icon="package"
        />
        <Action
          subject="view"
          command={refresh.ref}
          label={l10n("cloud-workspaces.refresh", "Refresh")}
          icon="refresh-cw"
        />
        <Action
          subject="row"
          command={openCloudWorkspace.ref}
          label={l10n("cloud-workspaces.open-workspace", "Open workspace")}
          icon="arrow-up-right"
        />
      </>
    ),
  },
});
export const templatesView = defineView({
  id: "templates",
  title: l10n("cloud-workspaces.templates", "Templates"),
  icon: "package",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Table
          refreshEvents={[changed]}
          emptyTitle={l10n("cloud-workspaces.no-published-templates", "No published templates")}
          emptyDescription={l10n(
            "cloud-workspaces.start-the-instance-then-add-a-catalog-template",
            "Start the instance, then add a catalog template.",
          )}
          columns={[
            { id: "name", label: l10n("cloud-workspaces.template", "Template") },
            { id: "version", label: l10n("cloud-workspaces.version", "Version") },
            { id: "status", label: l10n("cloud-workspaces.status", "Status") },
            { id: "description", label: l10n("cloud-workspaces.description", "Description") },
          ]}
          onRowActivate={async (ctx, { row }) => {
            await ctx.commands.execute(selectionCommands.viewPublishedTemplateRow.ref, { params: { rowId: row.id } });
          }}
          query={async (ctx, { renderer }) => {
            const id = renderer.resource?.id;
            if (!id) return { rows: [] };
            const instances = instancesFor(ctx.projectId);
            if ((await instances.get(id)).state !== "running") return { rows: [] };
            const templates = await instances.publishedTemplates(id);
            return {
              rows: templates.map((template) => ({
                id: instanceRowId(id, `${template.name}@${template.version}`),
                values: {
                  name: template.name,
                  version: template.version,
                  status: template.status,
                  description: template.description ?? "",
                },
              })),
            };
          }}
        />
        <Action
          subject="view"
          command={publishSelectedTemplate.ref}
          label={l10n("cloud-workspaces.add-template", "Add template")}
          icon="plus"
          variant="primary"
        />
        <Action
          subject="view"
          command={importSelectedTemplates.ref}
          label={l10n("cloud-workspaces.import-templates", "Import templates")}
          icon="package"
        />
        <Action
          subject="view"
          command={saveTemplate.ref}
          label={l10n("cloud-workspaces.save-template", "Save template")}
          icon="file-plus"
        />
        <Action
          subject="view"
          command={refresh.ref}
          label={l10n("cloud-workspaces.refresh", "Refresh")}
          icon="refresh-cw"
        />
        <Action
          subject="rows"
          command={selectionCommands.retireSelectedTemplates.ref}
          label={l10n("cloud-workspaces.remove", "Remove")}
          icon="trash-2"
          destructive
        />
        <Action
          subject="row"
          command={selectionCommands.viewPublishedTemplateRow.ref}
          label={l10n("cloud-workspaces.view-template", "View template")}
          icon="file-json"
        />
        <Action
          subject="row"
          command={selectionCommands.retireTemplateRow.ref}
          label={l10n("cloud-workspaces.remove-template", "Remove template")}
          icon="trash-2"
          destructive
        />
      </>
    ),
  },
});
export const machinesView = defineView({
  id: "machines",
  title: l10n("cloud-workspaces.machines", "Machines"),
  icon: "bot",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Table
          refreshEvents={[changed, "pstdio.cloud-control.event.automation-run-changed"]}
          emptyTitle={l10n("cloud-workspaces.no-machines-on-this-instance", "No machines on this instance")}
          emptyDescription={l10n(
            "cloud-workspaces.launch-a-machine-from-a-published-template",
            "Launch a machine from a published template.",
          )}
          columns={[
            { id: "name", label: l10n("cloud-workspaces.machine", "Machine") },
            { id: "template", label: l10n("cloud-workspaces.template", "Template") },
            { id: "state", label: l10n("cloud-workspaces.state", "State") },
            { id: "createdAt", label: l10n("cloud-workspaces.created-at", "Created at"), type: "date" },
            { id: "runtime", label: l10n("cloud-workspaces.runtime", "Runtime") },
            { id: "recovery", label: l10n("cloud-workspaces.recovery", "Recovery") },
            { id: "error", label: l10n("cloud-workspaces.error", "Error") },
          ]}
          query={async (ctx, { renderer }) => {
            const id = renderer.resource?.id;
            if (!id) return { rows: [] };
            const instances = instancesFor(ctx.projectId);
            if ((await instances.get(id)).state !== "running") return { rows: [] };
            const dismissed = new Set((await ctx.storage.get<string[]>(`dismissed-machines:${id}`)) ?? []);
            const machines = await instances.items<ControllerMachine>(id, "/v1/workspaces");
            const watches = await Promise.allSettled(
              machines
                .filter((machine) => !dismissed.has(machine.id))
                .map((machine) => ensureMachineWatch(ctx, id, machine)),
            );
            for (const watch of watches)
              if (watch.status === "rejected") ctx.logger.warn(`Machine state watch failed: ${String(watch.reason)}`);
            return {
              rows: await Promise.all(
                machines
                  .filter((machine) => !dismissed.has(machine.id))
                  .map(async (machine) =>
                    projectMachineRow(id, machine, await readyMachineCheckpoint(instances, id, machine)),
                  ),
              ),
            };
          }}
        />
        <Action
          subject="view"
          command={launchSelectedMachine.ref}
          label={l10n("cloud-workspaces.launch-machine", "Launch machine")}
          icon="plus"
          variant="primary"
        />
        <Action
          subject="view"
          command={refresh.ref}
          label={l10n("cloud-workspaces.refresh", "Refresh")}
          icon="refresh-cw"
        />
        <Action
          subject="rows"
          command={selectionCommands.deleteSelectedMachines.ref}
          label={l10n("cloud-workspaces.delete", "Delete")}
          icon="trash-2"
          destructive
        />
        <Action
          subject="row"
          command={deleteMachineRow.ref}
          label={l10n("cloud-workspaces.delete-machine", "Delete machine")}
          icon="trash-2"
          destructive
        />
      </>
    ),
  },
});
