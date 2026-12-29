import {
  accountEvents,
  defineCommand,
  defineView,
  type ExtensionContextBase,
  l10n,
  packageAsset,
} from "@pstdio/sdk/extensions";
import { Action, Table } from "@pstdio/sdk/extensions/components";
import { refresh } from "./commands";
import { deployedName, deployedStatus, listDeployed, workspaceAccess, workspaceSignIn } from "./deployed-controller";
import type { LabTemplate } from "./lab-model";
import { deployedInstanceTarget } from "./lab-navigation";
import { machineStateLabel } from "./machine-status";
import type { ControllerMachine } from "./machines";
import { projectTemplateName } from "./project-template-history";
import { changed } from "./resources";
import { jobFile, parseJob, projectFile } from "./testing/job-templates";

export const openDeployed = defineCommand({
  id: "deployed.open",
  title: l10n("cloud-workspaces.browse-deployed-pocketcoder-instance", "Browse deployed PocketCoder instance"),
  cli: true,
  async run(ctx) {
    const access = await workspaceAccess(ctx);
    const name = deployedName(await ctx.settings.all(), access);
    ctx.navigation.open(deployedInstanceTarget(ctx, name));
    return { name };
  },
});

const projectMachine = (machine: ControllerMachine) => ({
  id: machine.id,
  name: machine.external_id,
  template: projectTemplateName(machine) || `${machine.template.name}@${machine.template.version}`,
  state: machineStateLabel(machine.state),
  createdAt: machine.created_at,
  error: machine.reason_code ?? "",
});

export const readDeployed = defineCommand({
  id: "deployed.read",
  title: l10n("cloud-workspaces.read-deployed-pocketcoder-instance", "Read deployed PocketCoder instance"),
  cli: true,
  async run(ctx) {
    const access = await workspaceAccess(ctx);
    const name = deployedName(await ctx.settings.all(), access);
    const status = await deployedStatus(access);
    if (status.state !== "Connected") return { name, ...status, machines: [], templates: [] };
    const [machines, templates] = await Promise.all([
      listDeployed<ControllerMachine>(access, "/v1/workspaces"),
      listDeployed<LabTemplate>(access, "/v1/templates"),
    ]);
    return { name, ...status, machines: machines.map(projectMachine), templates };
  },
});

function currentTemplates(templates: LabTemplate[]) {
  const priority = (status: string) => {
    if (status === "active") return 2;
    return status === "retired" ? 0 : 1;
  };
  const current = new Map<string, LabTemplate>();
  for (const template of templates) {
    const previous = current.get(template.name);
    if (
      !previous ||
      priority(template.status) > priority(previous.status) ||
      (priority(template.status) === priority(previous.status) &&
        Bun.semver.order(template.version, previous.version) > 0)
    ) {
      current.set(template.name, template);
    }
  }
  return [...current.values()].map(({ name, version, status, description }) => ({
    id: `deployed:${name}`,
    values: { name, version, status, description: description ?? "" },
  }));
}

async function projectTemplates(ctx: ExtensionContextBase) {
  if (!ctx.workspaceFiles && !ctx.projectFiles) return [];
  const file = await projectFile(ctx).catch(() => null);
  if (!file)
    return [{ id: "project:invalid", values: { name: jobFile, version: "", status: "invalid", description: "" } }];
  return (["tests", "preview"] as const).flatMap((kind) => {
    if (!(kind in file.entries)) return [];
    const id = `project:${kind}`;
    try {
      const job = parseJob(kind, file.entries[kind]);
      return [{ id, values: { name: job.name, version: "", status: "project", description: `${jobFile} · ${kind}` } }];
    } catch {
      return [{ id, values: { name: jobFile, version: "", status: "invalid", description: kind } }];
    }
  });
}

export const deployedTemplatesView = defineView({
  id: "deployed-templates",
  title: l10n("cloud-workspaces.templates", "Templates"),
  icon: "package",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Table
          refreshEvents={[changed, accountEvents.changed]}
          emptyTitle={l10n("cloud-workspaces.no-visible-templates", "No visible templates")}
          columns={[
            { id: "name", label: l10n("cloud-workspaces.template", "Template") },
            { id: "version", label: l10n("cloud-workspaces.version", "Version") },
            { id: "status", label: l10n("cloud-workspaces.status", "Status") },
            { id: "description", label: l10n("cloud-workspaces.description", "Description") },
          ]}
          query={async (ctx) => {
            const access = await workspaceAccess(ctx);
            const [templates, jobs] = await Promise.all([
              listDeployed<LabTemplate>(access, "/v1/templates"),
              projectTemplates(ctx),
            ]);
            if (workspaceSignIn(access) !== workspaceSignIn(await workspaceAccess(ctx))) return { rows: [] };
            return { rows: [...currentTemplates(templates), ...jobs] };
          }}
        />
        <Action
          subject="view"
          command={refresh.ref}
          label={l10n("cloud-workspaces.refresh", "Refresh")}
          icon="refresh-cw"
        />
      </>
    ),
  },
});

export const deployedMachinesView = defineView({
  id: "deployed-machines",
  title: l10n("cloud-workspaces.machines", "Machines"),
  icon: "bot",
  body: {
    kind: "webview",
    entry: packageAsset("./deployed-machines-webview.tsx", import.meta.url),
    capabilities: ["commands.query", "commands.execute", "navigation.open"],
  },
});
