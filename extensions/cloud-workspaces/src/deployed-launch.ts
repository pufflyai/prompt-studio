import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { diagnosticError } from "./command-diagnostics";
import { createDeployedWorkspace, listDeployed, usesCloudAccount, workspaceAccess } from "./deployed-controller";
import type { LabTemplate } from "./lab-model";
import { changed } from "./resources";

export const deployedTemplateChoices = defineCommand({
  id: "deployed.template-choices",
  title: l10n(
    "cloud-workspaces.list-launchable-templates-on-the-deployed-controller",
    "List launchable templates on the deployed controller",
  ),
  async run(ctx) {
    const access = await workspaceAccess(ctx);
    const templates = await listDeployed<LabTemplate>(access, "/v1/templates");
    return templates
      .filter((template) => (usesCloudAccount(access) ? template.status === "active" : template.status !== "retired"))
      .sort((a, b) => Number(b.status === "active") - Number(a.status === "active"))
      .map(({ name, version, status }) => ({
        value: `${name}@${version}`,
        label: `${name} ${version}${status === "active" ? " (active)" : ""}`,
      }));
  },
});

export const launchDeployedWorkspace = defineCommand({
  id: "deployed.machine-launch",
  title: l10n("cloud-workspaces.launch-workspace", "Launch workspace"),
  mutating: true,
  params: {
    template: params.select({
      label: l10n("cloud-workspaces.template", "Template"),
      required: true,
      options: { command: deployedTemplateChoices.ref, valueField: "value", labelField: "label" },
    }),
    name: params.text({ label: l10n("cloud-workspaces.workspace-name", "Workspace name") }),
    requestId: params.text({ label: l10n("cloud-workspaces.launch-request-id", "Launch request ID") }),
  },
  async run(ctx, input) {
    const [name, version] = input.template.split("@");
    if (!name || !version) throw diagnosticError("template_version_missing", "Choose a published template version.");
    const idempotencyKey = input.requestId ?? ctx.invocationId;
    if (!/^[a-zA-Z0-9_-]{1,200}$/.test(idempotencyKey)) throw new Error("Invalid workspace launch request ID.");
    const externalId = input.name?.trim() || `lab-${idempotencyKey}`;
    const access = await workspaceAccess(ctx);
    const machine = await createDeployedWorkspace(access, { name, version, externalId, idempotencyKey }, ctx.signal);
    await ctx.events.emit(changed, {});
    return { machineId: machine.id, state: machine.state };
  },
});
