import { createHash } from "node:crypto";
import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { diagnosticError } from "./command-diagnostics";
import {
  createDeployedWorkspace,
  expectedCloudSignInParam,
  listDeployed,
  usesCloudAccount,
  type WorkspaceAccess,
  workspaceAccess,
  workspaceAccountKey,
  workspaceSignIn,
} from "./deployed-controller";
import type { LabTemplate } from "./lab-model";
import { changed } from "./resources";

export const deployedTemplateChoices = defineCommand({
  id: "deployed.template-choices",
  cli: true,
  title: l10n(
    "cloud-workspaces.list-launchable-templates-on-the-deployed-controller",
    "List launchable templates on the deployed controller",
  ),
  async run(ctx) {
    const access = await workspaceAccess(ctx);
    const templates = await listDeployed<LabTemplate>(access, "/v1/templates");
    const expectedCloudSignIn = workspaceSignIn(access);
    return templates
      .filter((template) => (usesCloudAccount(access) ? template.status === "active" : template.status !== "retired"))
      .sort((a, b) => Number(b.status === "active") - Number(a.status === "active"))
      .map(({ name, version, status }) => ({
        value: `${name}@${version}`,
        launchValue: `${name}@${version}@${expectedCloudSignIn}`,
        expectedCloudSignIn,
        label: `${name} ${version}${status === "active" ? " (active)" : ""}`,
      }));
  },
});

function launchTemplate(template: string, expectedCloudSignIn?: string) {
  const [name, version, selectedSignIn, extra] = template.split("@");
  if (!name || !version || selectedSignIn === "" || extra !== undefined)
    throw diagnosticError("template_version_missing", "Choose a published template version.");
  if (selectedSignIn && expectedCloudSignIn && selectedSignIn !== expectedCloudSignIn)
    throw new Error("The Cloud sign-in changed. Choose the template again.");
  return { name, version, reference: `${name}@${version}`, expectedCloudSignIn: selectedSignIn ?? expectedCloudSignIn };
}

function launchRecord(ctx: CommandContext, access: WorkspaceAccess, template: string, name: string) {
  const account = workspaceAccountKey(access);
  if (!account || !usesCloudAccount(access)) return;
  const identity = createHash("sha256")
    .update(JSON.stringify([account, access.session.deviceId, template, name]))
    .digest("base64url");
  return ctx.storage.records.id(`pending-workspace-launch:${identity}`);
}

async function clearLaunchRecord(ctx: CommandContext, recordId: string | undefined, key: string) {
  if (!recordId) return;
  const records = ctx.storage.records;
  const current = await records.read(recordId);
  const value = current.value;
  if (current.deleted || !value || typeof value !== "object" || !("key" in value) || value.key !== key) return;
  await records.commitIfCurrent({
    operationId: crypto.randomUUID(),
    edits: [{ recordId, expectedRevision: current.revision, deleted: true }],
  });
}

async function reserveLaunchKey(ctx: CommandContext, recordId: string | undefined, proposedKey: string) {
  if (!recordId) return proposedKey;
  const records = ctx.storage.records;
  for (let attempt = 0; attempt < 5; attempt++) {
    ctx.signal.throwIfAborted();
    const current = await records.read(recordId);
    const value = current.value;
    if (!current.deleted && value && typeof value === "object" && "key" in value && typeof value.key === "string")
      return value.key;
    const saved = await records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ recordId, expectedRevision: current.revision, replace: { key: proposedKey }, deleted: false }],
    });
    if (saved.state !== "refused") return proposedKey;
  }
  throw new Error("Could not save this workspace launch. Try again.");
}

export const launchDeployedWorkspace = defineCommand({
  id: "deployed.machine-launch",
  cli: true,
  title: l10n("cloud-workspaces.launch-workspace", "Launch workspace"),
  mutating: true,
  params: {
    template: params.select({
      label: l10n("cloud-workspaces.template", "Template"),
      required: true,
      options: { command: deployedTemplateChoices.ref, valueField: "launchValue", labelField: "label" },
    }),
    name: params.text({ label: l10n("cloud-workspaces.workspace-name", "Workspace name") }),
    expectedCloudSignIn: expectedCloudSignInParam,
    requestId: params.text({ label: l10n("cloud-workspaces.launch-request-id", "Launch request ID") }),
  },
  async run(ctx, input) {
    const template = launchTemplate(input.template, input.expectedCloudSignIn);
    const requestedKey = input.requestId ?? ctx.invocationId;
    if (!/^[a-zA-Z0-9_-]{1,200}$/.test(requestedKey)) throw new Error("Invalid workspace launch request ID.");
    const access = await workspaceAccess(ctx, template.expectedCloudSignIn);
    const workspaceName = input.name?.trim() ?? "";
    const record = launchRecord(ctx, access, template.reference, workspaceName);
    const key = await reserveLaunchKey(ctx, record, requestedKey);
    const externalId = workspaceName || `lab-${key}`;
    const machine = await createDeployedWorkspace(
      access,
      { name: template.name, version: template.version, externalId, idempotencyKey: key },
      ctx.signal,
    ).catch(async (error: unknown) => {
      if (error instanceof Error && "code" in error && error.code === "idempotency.conflict")
        await clearLaunchRecord(ctx, record, key);
      throw error;
    });
    await ctx.events.emit(changed, {});
    // The form sends a request ID and acknowledges delivery separately. Palette and CLI calls without
    // an explicit request ID start a new launch after a successful invocation.
    if (!input.requestId) await clearLaunchRecord(ctx, record, key);
    return { machineId: machine.id, state: machine.state, requestId: key };
  },
});

export const acknowledgeDeployedLaunch = defineCommand({
  id: "deployed.machine-launch-acknowledge",
  cli: true,
  title: l10n("cloud-workspaces.acknowledge-launch", "Acknowledge workspace launch"),
  mutating: true,
  params: {
    template: params.text({ required: true }),
    name: params.text(),
    requestId: params.text({ required: true }),
    expectedCloudSignIn: expectedCloudSignInParam,
  },
  async run(ctx, { template, name, requestId, expectedCloudSignIn }) {
    const selected = launchTemplate(template, expectedCloudSignIn);
    const access = await workspaceAccess(ctx, selected.expectedCloudSignIn);
    await clearLaunchRecord(ctx, launchRecord(ctx, access, selected.reference, name?.trim() ?? ""), requestId);
    return { acknowledged: true };
  },
});
