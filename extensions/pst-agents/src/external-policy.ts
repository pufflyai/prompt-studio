import type { CommandContext } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { loadAgent, profileGeneration, requireDevice } from "./profiles";
import { hash } from "./runs";
import { address } from "./storage";

const channelsSupervisor = "pstdio.channels.command.supervise";
const channelsRetirement = "pstdio.channels.command.prepare-binding-approval";
const addressPart = z
  .string()
  .min(1)
  .max(320)
  .regex(/^[^\p{C}]+$/u);
const identifier = z.string().regex(/^[A-Za-z0-9._:-]{1,160}$/);
export const installationSchema = z.strictObject({
  agentId: identifier,
  appId: addressPart,
  teamId: addressPart,
  channelId: addressPart,
});

// Previously saved sources carry a random approval revision. Retain their revocation
// and generation fences until the owner replaces them in Channels.
export const policySchema = z.object({
  ...installationSchema.shape,
  revision: z.string().optional(),
  deviceId: z.string(),
  enabled: z.boolean().optional(),
  minimumBindingGeneration: z.number().int().nonnegative().optional(),
});

export const requestSchema = installationSchema.extend({
  revision: identifier,
  threadId: addressPart,
  steerIfRequestId: addressPart.optional(),
  bindingGeneration: z.number().int().positive(),
  eventId: identifier,
  alertOccurrenceId: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  // Room for a 12,000-character channel message, its thread instructions and the list of shared files.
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

export const requireCaller = (ctx: CommandContext, kind: "channels" | "binding") => {
  const identity = ctx.invocation.authority;
  if (identity?.version !== 1 || identity.projectId !== ctx.projectId || !identity.subject) throw unavailable();
  const subject = identity.subject;
  const command = kind === "binding" ? channelsRetirement : channelsSupervisor;
  if (subject.kind === "automation" && subject.commandRef === command && subject.deviceId === identity.deviceId)
    return identity;
  throw unavailable();
};

export const policyAddress = async (ctx: CommandContext, target: Installation) => {
  const key = await hash(JSON.stringify([target.agentId, target.appId, target.teamId, target.channelId]));
  const legacy = address(ctx.storage.records, `external-policy:${key}`);
  const deletion = await ctx.storage.records.deletion(legacy);
  if (!deletion) return legacy;
  if (deletion === "pending") throw unavailable();
  // Preserve the channel's original address until the first erase. Later
  // profiles have distinct lifetimes and must never revive an old approval.
  const { agent } = await loadAgent(ctx.storage, target.agentId);
  return address(ctx.storage.records, `external-policy:${key}:${profileGeneration(agent)}`);
};

// A public, read-only identifier, never a credential. Only the verified Channels
// worker may start, continue or recover a request for an owner-saved source.
export const sourceRevision = async (
  ctx: CommandContext,
  input: Installation,
  agent: { createdAt: string; deviceId: string },
) => {
  const scope = [
    ctx.projectId,
    agent.deviceId,
    agent.createdAt,
    input.agentId,
    input.appId,
    input.teamId,
    input.channelId,
  ];
  return `source:${await hash(JSON.stringify(scope))}`;
};

export const currentTarget = async (ctx: CommandContext, input: TargetRequest) => {
  const { agent } = await loadAgent(ctx.storage, input.agentId);
  await requireDevice(ctx, agent);
  const record = await ctx.storage.records.get(await policyAddress(ctx, input));
  const fence = record ? policySchema.parse(record.value) : undefined;
  if (input.bindingGeneration < (fence?.minimumBindingGeneration ?? 0)) throw unavailable();
  const legacy = fence?.enabled && fence.revision === input.revision && fence.deviceId === agent.deviceId;
  if (!legacy && input.revision !== (await sourceRevision(ctx, input, agent))) throw unavailable();
  return agent;
};
