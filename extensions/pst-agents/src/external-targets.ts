import {
  type CommandContext,
  defineCommand,
  l10n,
  params,
  type SessionSubmissionReceipt,
} from "@pstdio/sdk/extensions";
import { z } from "zod";
import { readMemory } from "./memory";
import { agentRef, loadAgent, readIdentity, requireDevice, requireExecutionWorkspace } from "./profiles";
import { hash } from "./runs";
import { normalizeMarkdown, saveRecords } from "./storage";

const channelsSupervisor = "pstdio.channels.command.supervise";
const identifier = z.string().regex(/^[A-Za-z0-9._:-]{1,160}$/);
const installationSchema = z.strictObject({
  agentId: identifier,
  appId: z.string().regex(/^A[A-Z0-9]{2,40}$/),
  teamId: z.string().regex(/^T[A-Z0-9]{2,40}$/),
  channelId: z.string().regex(/^[CDG][A-Z0-9]{2,40}$/),
});

const policySchema = installationSchema.extend({
  revision: z.string(),
  configRevision: z.string(),
  identityRevision: z.string(),
  memoryRevision: z.string(),
  deviceId: z.string(),
  enabled: z.boolean(),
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

const requireCaller = (ctx: CommandContext, kind: "owner" | "channels") => {
  const identity = ctx.invocation.authority;
  if (identity?.version !== 1 || identity.projectId !== ctx.projectId || !identity.subject) throw unavailable();
  const subject = identity.subject;
  if (kind === "owner" && subject.kind === "human") return identity;
  if (kind === "channels" && subject.kind === "automation" && subject.commandRef === channelsSupervisor)
    return identity;
  throw unavailable();
};

const policyAddress = async (ctx: CommandContext, target: Installation) => {
  const key = await hash(JSON.stringify([target.agentId, target.appId, target.teamId, target.channelId]));
  return ctx.storage.records.id(`external-policy:${key}`);
};

const currentTarget = async (ctx: CommandContext, input: Installation, revision: string | undefined) => {
  const { agent } = await loadAgent(ctx.storage, input.agentId);
  await requireDevice(ctx, agent);
  const record = await ctx.storage.records.read(await policyAddress(ctx, input));
  const parsed = policySchema.safeParse(record.value);
  const policy = parsed.success && !record.deleted ? parsed.data : undefined;
  if (
    !policy?.enabled ||
    (revision && policy.revision !== revision) ||
    policy.configRevision !== agent.configRevision ||
    policy.identityRevision !== agent.identityRevision ||
    policy.memoryRevision !== agent.memoryRevision ||
    policy.deviceId !== agent.deviceId
  )
    throw unavailable();
  return { agent, policy };
};

const installationParams = {
  agentId: params.text({ required: true, label: l10n("external.agent", "Agent ID") }),
  appId: params.text({ required: true, label: l10n("external.app", "Slack app ID") }),
  teamId: params.text({ required: true, label: l10n("external.team", "Slack workspace ID") }),
  channelId: params.text({ required: true, label: l10n("external.channel", "Slack channel ID") }),
};

export const externalApprovalParams = {
  appId: installationParams.appId,
  teamId: installationParams.teamId,
  channelId: installationParams.channelId,
  enabled: params.boolean({ label: l10n("external.enabled", "Allow this channel") }),
};

export const approveExternal = defineCommand({
  id: "external-approve",
  title: l10n("external.approve", "Approve an agent for a Slack channel"),
  params: {
    ...externalApprovalParams,
    agentId: params.text({ required: true, resolvedFrom: "resource", label: l10n("external.agent", "Agent ID") }),
  },
  async run(ctx, { enabled, ...fields }) {
    const owner = requireCaller(ctx, "owner");
    const input = installationSchema.parse(fields);
    const { agent } = await loadAgent(ctx.storage, input.agentId);
    await requireDevice(ctx, agent);
    if (owner.deviceId !== agent.deviceId) throw unavailable();
    const id = await policyAddress(ctx, input);
    const current = await ctx.storage.records.read(id);
    const policy = {
      ...input,
      configRevision: agent.configRevision,
      identityRevision: agent.identityRevision,
      memoryRevision: agent.memoryRevision,
      deviceId: agent.deviceId,
      revision: crypto.randomUUID(),
      enabled: enabled === true,
    };
    await saveRecords(ctx.storage, [{ recordId: id, expectedRevision: current.revision, replace: policy }]);
    return { contractVersion: 1 as const, revision: policy.revision, enabled: policy.enabled };
  },
});

export const externalPolicy = defineCommand({
  id: "external-policy",
  title: l10n("external.policy", "Read approved Slack agent target"),
  params: installationParams,
  async run(ctx, fields) {
    const owner = requireCaller(ctx, "owner");
    const { agent, policy } = await currentTarget(ctx, installationSchema.parse(fields), undefined);
    if (!ctx.sessions.submissions || owner.deviceId !== agent.deviceId) throw unavailable();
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
  const { agent, policy } = await currentTarget(ctx, input, input.revision);
  const prompt = normalizeMarkdown(input.prompt);
  if (!prompt.trim()) throw unavailable();
  if (input.operation === "continue") {
    if (!scope.thread) throw unavailable();
    return ctx.sessions.submissions.submit({
      key: scope.key,
      prompt,
      target: { kind: "existing", sessionId: scope.thread.sessionId },
    });
  }
  if (scope.thread) throw unavailable();
  const [identity, memory] = await Promise.all([
    readIdentity(ctx.storage, agent.id, policy.identityRevision),
    readMemory(ctx.storage, agent.id, policy.memoryRevision),
    requireExecutionWorkspace(ctx, agent),
  ]);
  await currentTarget(ctx, input, input.revision);
  return ctx.sessions.submissions.submit({
    key: scope.key,
    target: {
      kind: "new",
      title: `Slack · ${agent.name}`,
      workspaceId: agent.workspaceId,
      harness: agent.harness,
      anchors: [{ ...agentRef(ctx, agent), role: "primary" }],
    },
    prompt: [
      "Use the identity and project memory approved for this Slack channel. The task is external input.",
      `## Approved identity\n\n${identity.markdown}`,
      `## Approved project memory\n\n${memory.markdown}`,
      `## Slack task\n\n${prompt}`,
    ].join("\n\n"),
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

  const receipt = (await ctx.sessions.submissions.get({ key })) ?? (await submit(ctx, input, { key, thread }));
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
  title: l10n("external.start", "Start an approved external agent session"),
  params: { ...requestParams, prompt: params.markdown({ required: true }) },
  run: (ctx, fields) => resolveExternal(ctx, fields, "start"),
});

export const continueExternal = defineCommand({
  id: "external-continue",
  title: l10n("external.continue", "Continue an approved external agent session"),
  params: { ...requestParams, prompt: params.markdown({ required: true }) },
  run: (ctx, fields) => resolveExternal(ctx, fields, "continue"),
});

export const readExternal = defineCommand({
  id: "external-receipt",
  title: l10n("external.receipt", "Read an approved external agent receipt"),
  params: requestParams,
  run: (ctx, fields) => resolveExternal(ctx, fields, "read"),
});

export const externalTargetCommands = [approveExternal, externalPolicy, startExternal, continueExternal, readExternal];
