import {
  type CommandContext,
  defineCommand,
  l10n,
  params,
  type SessionSubmissionInput,
  type SessionSubmissionReceipt,
  type StorageRecord,
} from "@pstdio/sdk/extensions";
import { z } from "zod";
import { AgentOff, requireEnabledAgent, withEnabledAgent } from "./agent-state";
import { changed } from "./events";
import { externalWorkspace, retireExternalWorkspace } from "./external-workspace";
import {
  agentRef,
  agentSchema,
  loadAgent,
  requireDevice,
  requireExecutionWorkspace,
  supportsSupervisorHarness,
} from "./profiles";
import { hash } from "./runs";
import { agentKey, saveRecords } from "./storage";

const channelsSupervisor = "pstdio.channels.command.supervise";
const channelsBindingApproval = "pstdio.channels.command.prepare-binding-approval";
const identifier = z.string().regex(/^[A-Za-z0-9._:-]{1,160}$/);
const installationSchema = z.strictObject({
  agentId: identifier,
  appId: z.string().regex(/^A[A-Z0-9]{2,40}$/),
  teamId: z.string().regex(/^T[A-Z0-9]{2,40}$/),
  channelId: z.string().regex(/^[CDG][A-Z0-9]{2,40}$/),
});

export const policySchema = installationSchema.extend({
  revision: z.string(),
  configRevision: z.string(),
  identityRevision: z.string(),
  memoryRevision: z.string(),
  deviceId: z.string(),
  enabled: z.boolean(),
  minimumBindingGeneration: z.number().int().nonnegative().optional(),
});

const requestSchema = installationSchema.extend({
  revision: identifier,
  threadId: z.string().regex(/^\d{10,}\.\d{6}$/),
  bindingGeneration: z.number().int().positive(),
  eventId: identifier,
  prompt: z.string().max(13_000).optional(),
});

type Installation = z.infer<typeof installationSchema>;
type TargetRequest = z.infer<typeof requestSchema> & { operation: "start" | "continue" | "read" };

const unavailable = () =>
  Object.assign(new Error("This external agent target is unavailable."), { code: "target_unavailable" });

const requireCaller = (ctx: CommandContext, kind: "owner" | "channels" | "binding") => {
  const identity = ctx.invocation.authority;
  if (identity?.version !== 1 || identity.projectId !== ctx.projectId || !identity.subject) throw unavailable();
  const subject = identity.subject;
  if ((kind === "owner" || kind === "binding") && subject.kind === "human") return identity;
  const command = kind === "binding" ? channelsBindingApproval : channelsSupervisor;
  if (kind !== "owner" && subject.kind === "automation" && subject.commandRef === command) return identity;
  throw unavailable();
};

const policyAddress = async (ctx: CommandContext, target: Installation) => {
  const key = await hash(JSON.stringify([target.agentId, target.appId, target.teamId, target.channelId]));
  return ctx.storage.records.id(`external-policy:${key}`);
};

const currentTarget = async (
  ctx: CommandContext,
  input: Installation & { bindingGeneration?: number },
  revision: string | undefined,
) => {
  const { agent } = await loadAgent(ctx.storage, input.agentId);
  await requireDevice(ctx, agent);
  const record = await ctx.storage.records.read(await policyAddress(ctx, input));
  const parsed = policySchema.safeParse(record.value);
  const policy = parsed.success && !record.deleted ? parsed.data : undefined;
  if (
    !policy?.enabled ||
    (revision && policy.revision !== revision) ||
    (input.bindingGeneration !== undefined && input.bindingGeneration < (policy.minimumBindingGeneration ?? 0)) ||
    policy.configRevision !== agent.configRevision ||
    policy.identityRevision !== agent.identityRevision ||
    policy.memoryRevision !== agent.memoryRevision ||
    policy.deviceId !== agent.deviceId
  )
    throw unavailable();
  return { agent, policy };
};

const installationParams = {
  agentId: params.text({ required: true, label: l10n("external.agent", "Supervisor ID") }),
  appId: params.text({ required: true, label: l10n("external.app", "App ID") }),
  teamId: params.text({ required: true, label: l10n("external.team", "Workspace ID") }),
  channelId: params.text({ required: true, label: l10n("external.channel", "Channel ID") }),
};

export const externalApprovalParams = {
  appId: installationParams.appId,
  teamId: installationParams.teamId,
  channelId: installationParams.channelId,
  enabled: params.boolean({ label: l10n("external.enabled", "Allow this channel") }),
};

const savePolicy = (
  ctx: CommandContext,
  record: StorageRecord,
  agent: StorageRecord,
  policy: z.infer<typeof policySchema>,
) =>
  saveRecords(ctx.storage, [
    { recordId: record.recordId, expectedRevision: record.revision, deleted: false, replace: policy },
    // The host checks this revision within the queue transaction.
    {
      recordId: agent.recordId,
      expectedRevision: agent.revision,
      set: { "/externalPolicyRevision": crypto.randomUUID() },
    },
  ]);

export const channelContext = (agent: { configRevision: string; identityRevision: string; memoryRevision: string }) =>
  [agent.configRevision, agent.identityRevision, agent.memoryRevision].join(":");

export const approveExternal = defineCommand({
  id: "external-approve",
  requiresOwnerConfirmation: true,
  title: l10n("external.approve", "Manage channel access"),
  params: {
    ...externalApprovalParams,
    expectedRevision: params.text(),
    expectedContext: params.text(),
    agentId: params.text({ required: true, resolvedFrom: "resource", label: l10n("external.agent", "Supervisor ID") }),
  },
  async run(ctx, { enabled, expectedRevision, expectedContext, ...fields }) {
    const owner = requireCaller(ctx, "owner");
    const input = installationSchema.parse(fields);
    const { agent, record: savedAgent } = await loadAgent(ctx.storage, input.agentId);
    await requireDevice(ctx, agent);
    if (owner.deviceId !== agent.deviceId) throw unavailable();
    const id = await policyAddress(ctx, input);
    const current = await ctx.storage.records.read(id);
    const previous = current.exists && !current.deleted ? policySchema.parse(current.value) : undefined;
    if (expectedRevision !== undefined && expectedRevision !== (previous?.revision ?? "new"))
      throw new Error("Channel access changed. Review it again.");
    if (enabled && expectedContext && expectedContext !== channelContext(agent))
      throw new Error("The saved instructions, memory or configuration changed. Review them again.");
    const policy = {
      ...input,
      configRevision: agent.configRevision,
      identityRevision: agent.identityRevision,
      memoryRevision: agent.memoryRevision,
      deviceId: agent.deviceId,
      revision: crypto.randomUUID(),
      enabled: enabled === true,
    };
    await savePolicy(ctx, current, savedAgent, policy);
    await changed(ctx, agent.id).catch(() => undefined);
    return { contractVersion: 1 as const, revision: policy.revision, enabled: policy.enabled };
  },
});

export const retireExternalBinding = defineCommand({
  id: "external-fence-binding",
  title: l10n("external.fenceBinding", "Retire a Slack binding generation"),
  params: {
    ...installationParams,
    revision: params.text({ required: true }),
    generation: params.number({ required: true }),
  },
  async run(ctx, { revision, generation, ...fields }) {
    const caller = requireCaller(ctx, "binding");
    const input = installationSchema.parse(fields);
    const next = z.number().int().positive().parse(generation);
    const record = await ctx.storage.records.read(await policyAddress(ctx, input));
    const parsed = policySchema.safeParse(record.value);
    const policy = parsed.success && !record.deleted ? parsed.data : undefined;
    const fenced = { contractVersion: 1 as const, fenced: true as const };
    if (!policy?.enabled || policy.revision !== revision || next <= (policy.minimumBindingGeneration ?? 0))
      return fenced;
    const savedAgent = await ctx.storage.records.read(ctx.storage.records.id(agentKey(input.agentId)));
    if (!savedAgent.exists || savedAgent.deleted) return fenced;
    const agent = agentSchema.parse(savedAgent.value);
    await requireDevice(ctx, agent);
    if (caller.deviceId !== agent.deviceId) throw unavailable();

    await savePolicy(ctx, record, savedAgent, { ...policy, minimumBindingGeneration: next });
    return fenced;
  },
});

export const externalPolicy = defineCommand({
  id: "external-policy",
  title: l10n("external.policy", "Read approved Slack Supervisor target"),
  params: installationParams,
  async run(ctx, fields) {
    const caller = requireCaller(ctx, "binding");
    const { agent, policy } = await currentTarget(ctx, installationSchema.parse(fields), undefined);
    if (!ctx.sessions.submissions || caller.deviceId !== agent.deviceId) throw unavailable();
    return { contractVersion: 1 as const, revision: policy.revision, agentId: policy.agentId };
  },
});

type ThreadTarget = { audiencePartition: string; sessionId: string; deviceId: string };
const threadSchema = z.strictObject({
  audiencePartition: z.string(),
  sessionId: z.string(),
  deviceId: z.string(),
});
const reply = (receipt: SessionSubmissionReceipt, runId: string, audiencePartition: string) => ({
  contractVersion: 1 as const,
  runId,
  status: "submitted" as const,
  target: { ...receipt, audiencePartition },
});

const submit = async (
  ctx: CommandContext,
  input: TargetRequest,
  scope: { key: string; thread: ThreadTarget | undefined },
) => {
  if (input.operation === "read" || !input.prompt) return null;
  const prompt = input.prompt;
  if (!prompt.trim() || prompt.includes("\0") || /[\uD800-\uDFFF]/u.test(prompt)) throw unavailable();
  return withEnabledAgent(ctx, input.agentId, async ({ record }) => {
    const { agent, policy } = await currentTarget(ctx, input, input.revision);
    const precondition = { recordId: record.recordId, revision: record.revision };
    const admit = (
      target: SessionSubmissionInput["target"],
      workspace?: Awaited<ReturnType<typeof externalWorkspace>>,
    ) =>
      ctx.sessions.submissions
        .submit({
          key: scope.key,
          precondition,
          ...(workspace ? { preconditions: [workspace.guard] } : {}),
          prompt,
          target,
        })
        .catch(async (error: unknown) => {
          if (!(error instanceof Error) || error.name !== "SessionCreateRefused") throw error;
          const { record: current } = await requireEnabledAgent(ctx, input.agentId);
          if (current.revision !== precondition.revision) {
            await currentTarget(ctx, input, input.revision);
            return null;
          }
          const admitted = workspace && (await retireExternalWorkspace(ctx, scope.key, workspace));
          if (admitted) return admitted;
          throw error;
        });
    if (input.operation === "continue") {
      if (!scope.thread) throw unavailable();
      return admit({ kind: "existing", sessionId: scope.thread.sessionId });
    }
    if (scope.thread) throw unavailable();
    if (!supportsSupervisorHarness(agent.harness.harnessId)) throw unavailable();
    await requireExecutionWorkspace(ctx, agent);
    const workspace = await externalWorkspace(ctx, scope.key, {
      agentId: agent.id,
      identityRevision: policy.identityRevision,
      memoryRevision: policy.memoryRevision,
    });
    try {
      await currentTarget(ctx, input, input.revision);
      return await admit(
        {
          kind: "new",
          title: "Slack · Supervisor",
          workspaceId: workspace.id,
          harness: agent.harness,
          anchors: [{ ...agentRef(ctx, agent), role: "primary" }],
        },
        workspace,
      );
    } catch (error) {
      if (
        error instanceof AgentOff ||
        (error instanceof Error && "code" in error && error.code === "target_unavailable")
      ) {
        await retireExternalWorkspace(ctx, scope.key, workspace);
      }
      throw error;
    }
  });
};

const requestParams = {
  ...installationParams,
  revision: params.text({ required: true }),
  threadId: params.text({ required: true }),
  bindingGeneration: params.number({ required: true }),
  eventId: params.text({ required: true }),
};

const resolveExternal = async (
  ctx: CommandContext,
  fields: z.input<typeof requestSchema>,
  operation: TargetRequest["operation"],
) => {
  const authority = requireCaller(ctx, "channels");
  const input = { ...requestSchema.parse(fields), operation };
  const { policy } = await currentTarget(ctx, input, input.revision);
  if (!ctx.sessions.submissions || authority.deviceId !== policy.deviceId) throw unavailable();
  const audiencePartition = await hash(
    JSON.stringify([
      input.agentId,
      input.revision,
      input.appId,
      input.teamId,
      input.channelId,
      input.threadId,
      input.bindingGeneration,
    ]),
  );
  const key = `external-agent:${await hash(JSON.stringify([audiencePartition, input.eventId]))}`;
  const address = ctx.storage.records.id(`external-thread:${audiencePartition}`);
  const captured = await ctx.storage.records.read(address);
  const thread = captured.exists && !captured.deleted ? threadSchema.parse(captured.value) : undefined;

  const receipt =
    (await ctx.sessions.submissions.get({ key })) ??
    (await submit(ctx, input, { key, thread }).catch((error: unknown) => {
      if (error instanceof AgentOff) return "skipped" as const;
      throw error;
    }));
  if (receipt === "skipped") return { contractVersion: 1 as const, runId: key, status: receipt, target: null };
  if (!receipt) return { contractVersion: 1 as const, runId: key, status: "queued" as const, target: null };
  if (receipt.projectId !== ctx.projectId || receipt.deviceId !== policy.deviceId) throw unavailable();
  if (thread && thread.sessionId !== receipt.sessionId) throw unavailable();
  if (!thread) {
    await saveRecords(ctx.storage, [
      {
        recordId: address,
        expectedRevision: captured.revision,
        replace: { audiencePartition, deviceId: receipt.deviceId, sessionId: receipt.sessionId },
      },
    ]);
  }
  return reply(receipt, key, audiencePartition);
};

export const startExternal = defineCommand({
  id: "external-start",
  title: l10n("external.start", "Start an approved external Supervisor session"),
  params: { ...requestParams, prompt: params.markdown({ required: true }) },
  run: (ctx, fields) => resolveExternal(ctx, fields, "start"),
});

export const continueExternal = defineCommand({
  id: "external-continue",
  title: l10n("external.continue", "Continue an approved external Supervisor session"),
  params: { ...requestParams, prompt: params.markdown({ required: true }) },
  run: (ctx, fields) => resolveExternal(ctx, fields, "continue"),
});

export const readExternal = defineCommand({
  id: "external-receipt",
  title: l10n("external.receipt", "Read an approved external Supervisor receipt"),
  params: requestParams,
  run: (ctx, fields) => resolveExternal(ctx, fields, "read"),
});

export const externalTargetCommands = [
  approveExternal,
  externalPolicy,
  retireExternalBinding,
  startExternal,
  continueExternal,
  readExternal,
];
