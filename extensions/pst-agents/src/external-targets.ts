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
import { alertSession } from "./alert-session";
import { changed } from "./events";
import {
  currentTarget,
  installationSchema,
  policyAddress,
  policySchema,
  requestSchema,
  requireCaller,
  type TargetRequest,
  unavailable,
} from "./external-policy";
import { externalWorkspace, retireExternalWorkspace, SnapshotChanged } from "./external-workspace";
import {
  agentRef,
  agentSchema,
  loadAgent,
  requireDevice,
  requireExecutionWorkspace,
  supportsSupervisorHarness,
} from "./profiles";
import { hash } from "./runs";
import { agentKey, StaleRevision, saveRecords } from "./storage";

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

export const approveExternal = defineCommand({
  id: "external-approve",
  requiresOwnerConfirmation: true,
  title: l10n("external.approve", "Manage channel access"),
  params: {
    ...externalApprovalParams,
    expectedRevision: params.text(),
    agentId: params.text({ required: true, resolvedFrom: "resource", label: l10n("external.agent", "Supervisor ID") }),
  },
  async run(ctx, { enabled, expectedRevision, ...fields }) {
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
    const policy = {
      ...input,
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

// A late attempt conflicts with the receipt a newer attempt for this event saved. When this attempt's
// agent or folder guard has moved on, recover that receipt; otherwise the conflict is genuine.
const recoverSuperseded = async (
  ctx: CommandContext,
  input: TargetRequest,
  key: string,
  guards: Array<{ recordId: string; revision: string } | undefined>,
  conflict: Error,
) => {
  const reads = guards.map(
    async (guard) => guard && (await ctx.storage.records.read(guard.recordId)).revision !== guard.revision,
  );
  if (!(await Promise.all(reads)).some(Boolean)) throw conflict;
  await currentTarget(ctx, input, input.revision);
  return ctx.sessions.submissions.get({ key });
};

const submit = async (
  ctx: CommandContext,
  input: TargetRequest,
  scope: { key: string; thread: ThreadTarget | undefined },
) => {
  if (input.operation === "read" || !input.prompt) return null;
  const prompt = input.prompt;
  if (!prompt.trim() || prompt.includes("\0") || /[\uD800-\uDFFF]/u.test(prompt)) throw unavailable();
  return withEnabledAgent(ctx, input.agentId, async ({ agent: saved, record }) => {
    const { agent } = await currentTarget(ctx, input, input.revision);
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
          ...(input.attachments ? { attachments: input.attachments } : {}),
          target,
        })
        .catch(async (error: unknown) => {
          if (error instanceof Error && error.message === "idempotency_conflict")
            return recoverSuperseded(ctx, input, scope.key, [precondition, workspace?.guard], error);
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
    if (input.alertOccurrenceId) {
      const sessionId = await alertSession(ctx, agent.id, input.alertOccurrenceId, agent.deviceId);
      return admit({ kind: "existing", sessionId });
    }
    if (!supportsSupervisorHarness(agent.harness.harnessId)) throw unavailable();
    await requireExecutionWorkspace(ctx, agent);
    // A new thread starts from the instructions and memory of the agent record that guards admission.
    const workspace = await externalWorkspace(
      ctx,
      scope.key,
      { agentId: saved.id, identityRevision: saved.identityRevision, memoryRevision: saved.memoryRevision },
      precondition,
    ).catch((error: unknown) => {
      // A newer attempt owns the folder; this event stays queued for retry.
      if (error instanceof SnapshotChanged) return null;
      throw error;
    });
    if (!workspace) return null;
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
  fields: Omit<z.input<typeof requestSchema>, "attachments"> & { attachments?: unknown },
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
    ]).catch(async (error: unknown) => {
      if (!(error instanceof StaleRevision)) throw error;
      // Another attempt for this thread saved first; it must name the same session.
      const saved = await ctx.storage.records.read(address);
      if (saved.deleted || threadSchema.parse(saved.value).sessionId !== receipt.sessionId) throw unavailable();
    });
  }
  return reply(receipt, key, audiencePartition);
};

const submissionParams = {
  ...requestParams,
  prompt: params.markdown({ required: true }),
  attachments: params.json(),
};

export const startExternal = defineCommand({
  id: "external-start",
  title: l10n("external.start", "Start an approved external Supervisor session"),
  params: { ...submissionParams, alertOccurrenceId: params.text() },
  run: (ctx, fields) => resolveExternal(ctx, fields, "start"),
});

export const continueExternal = defineCommand({
  id: "external-continue",
  title: l10n("external.continue", "Continue an approved external Supervisor session"),
  params: submissionParams,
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
