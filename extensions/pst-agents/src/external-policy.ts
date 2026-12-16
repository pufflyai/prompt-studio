import type { CommandContext } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { loadAgent, requireDevice } from "./profiles";
import { hash } from "./runs";

const channelsSupervisor = "pstdio.channels.command.supervise";
const channelsBindingApproval = "pstdio.channels.command.prepare-binding-approval";
const identifier = z.string().regex(/^[A-Za-z0-9._:-]{1,160}$/);
export const installationSchema = z.strictObject({
  agentId: identifier,
  appId: z.string().regex(/^A[A-Z0-9]{2,40}$/),
  teamId: z.string().regex(/^T[A-Z0-9]{2,40}$/),
  channelId: z.string().regex(/^[CDG][A-Z0-9]{2,40}$/),
});

// Approval covers the exact installation, not a Supervisor revision. A plain object drops the
// config, identity and memory revisions that older approvals still store.
export const policySchema = z.object({
  ...installationSchema.shape,
  revision: z.string(),
  deviceId: z.string(),
  enabled: z.boolean(),
  minimumBindingGeneration: z.number().int().nonnegative().optional(),
});

export const requestSchema = installationSchema.extend({
  revision: identifier,
  threadId: z.string().regex(/^\d{10,}\.\d{6}$/),
  bindingGeneration: z.number().int().positive(),
  eventId: identifier,
  alertOccurrenceId: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  // Room for a 12,000-character Slack message, its thread instructions and the list of shared files.
  prompt: z.string().max(20_000).optional(),
  // Session attachments Channels uploaded for this message. The host checks that they exist in this project.
  attachments: z
    .array(z.strictObject({ file_id: identifier }))
    .min(1)
    .max(10)
    .optional(),
});

type Installation = z.infer<typeof installationSchema>;
export type TargetRequest = z.infer<typeof requestSchema> & { operation: "start" | "continue" | "read" };

export const unavailable = () =>
  Object.assign(new Error("This external agent target is unavailable."), { code: "target_unavailable" });

export const requireCaller = (ctx: CommandContext, kind: "owner" | "channels" | "binding") => {
  const identity = ctx.invocation.authority;
  if (identity?.version !== 1 || identity.projectId !== ctx.projectId || !identity.subject) throw unavailable();
  const subject = identity.subject;
  if ((kind === "owner" || kind === "binding") && subject.kind === "human") return identity;
  const command = kind === "binding" ? channelsBindingApproval : channelsSupervisor;
  if (kind !== "owner" && subject.kind === "automation" && subject.commandRef === command) return identity;
  throw unavailable();
};

export const policyAddress = async (ctx: CommandContext, target: Installation) => {
  const key = await hash(JSON.stringify([target.agentId, target.appId, target.teamId, target.channelId]));
  return ctx.storage.records.id(`external-policy:${key}`);
};

export const currentTarget = async (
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
    policy.deviceId !== agent.deviceId
  )
    throw unavailable();
  return { agent, policy };
};
