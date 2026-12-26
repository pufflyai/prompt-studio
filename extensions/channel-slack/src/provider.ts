import { type CommandContext, commandRef, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import type { DeliveryRequest } from "./contracts";
import { deliver, describe, schema } from "./contracts";
import { emojiName, slackMessageId } from "./delivery";
import { type Connection, gateways, runGateway } from "./gateway-process";
import { slackChannelId, slackTeamId } from "./gateway-protocol";
import { slackAppId } from "./slack-ingress";
import { discoverSlack, InvalidCredentials } from "./slack-setup";

const gatewayId = "pstdio.channel-slack.command.gateway";
const denied = () => new Error("Unavailable Slack connection.");
const caller = (ctx: CommandContext, command = "pstdio.channels.command.supervise") => {
  const identity = ctx.invocation.authority;
  const subject = identity?.subject;
  if (
    identity?.version !== 1 ||
    identity.projectId !== ctx.projectId ||
    subject?.kind !== "automation" ||
    subject.commandRef !== command ||
    subject.deviceId !== identity.deviceId
  )
    throw denied();
  return subject;
};
export const inspect = defineCommand({
  id: "inspect",
  title: l10n("provider.inspect", "Verify Slack workspace"),
  params: { channelId: params.text() },
  run(ctx, { channelId }) {
    if (channelId && !slackChannelId.test(channelId)) throw denied();
    return discoverSlack(ctx, channelId ?? "");
  },
});

// Enqueue can return after stop, and a queued child can run before enqueue returns.
// Fence both paths with the supervisor identity before the child can become live.
type Startup = { router: string; controller: AbortController; workerId?: string };
const starts = new Map<string, Startup>();

const enqueueGateway = async (ctx: CommandContext, connection: Connection) => {
  const { router: runId, workspaceId } = connection;
  const pending = starts.get(ctx.projectId);
  const startup: Startup = pending?.router === runId ? pending : { router: runId, controller: new AbortController() };
  if (pending !== startup) pending?.controller.abort();
  starts.set(ctx.projectId, startup);
  const run = await ctx.automation.enqueue({
    command: gatewayId,
    key: runId,
    input: { params: { request: connection }, workspaceId },
  });
  if (startup.controller.signal.aborted) {
    await ctx.automation.cancel(run.id);
    return;
  }
  startup.workerId = run.id;
  return run;
};

const stopStartup = async (ctx: CommandContext, runId: string) => {
  const pending = starts.get(ctx.projectId);
  if (!pending || pending.router !== runId) throw denied();
  starts.delete(ctx.projectId);
  pending.controller.abort();
  if (pending.workerId) await ctx.automation.cancel(pending.workerId);
  return pending.workerId ?? runId;
};

export const gateway = defineCommand({
  id: "gateway",
  automation: true,
  title: l10n("provider.gateway", "Connect Slack"),
  params: schema,
  async run(ctx, { request }) {
    const subject = caller(ctx, gatewayId);
    const c = request as Connection;
    const startup = starts.get(ctx.projectId);
    if (!startup || startup.router !== c.router) return { health: "offline" as const };
    const signal = AbortSignal.any([ctx.signal, startup.controller.signal]);
    const workspace = await ctx.workspaces.getDefault();
    if (
      ctx.source !== "automation" ||
      !workspace?.rootPath ||
      workspace.id !== c.workspaceId ||
      gateways.has(ctx.projectId)
    )
      throw denied();
    const details = await discoverSlack(ctx, "", !!c.inboundAppId).catch((error) =>
      error instanceof InvalidCredentials ? ("credential_unavailable" as const) : ("offline" as const),
    );
    if (typeof details === "string") return { health: details };
    if (details.teamId !== c.teamId || (c.inboundAppId && details.appId !== c.inboundAppId))
      return { health: "wrong_workspace" };
    if (signal.aborted || gateways.has(ctx.projectId)) return { health: "offline" as const };
    return runGateway({ ...ctx, signal }, c, workspace.rootPath, subject.runId);
  },
});

export const describeSlack = defineCommand({
  id: "describe",
  implements: [describe],
  params: schema,
  title: l10n("provider.describe", "Check Slack connection"),
  async run(ctx, { request }) {
    const { runId } = caller(ctx);
    const { operation, account, appId, generation, workspaceId } = request as {
      operation: string;
      account: string;
      appId?: string;
      generation: number;
      workspaceId: string;
    };
    if (
      !slackTeamId.test(account) ||
      (appId && !slackAppId.test(appId)) ||
      !Number.isSafeInteger(generation) ||
      generation < 1
    )
      throw denied();
    const live = gateways.get(ctx.projectId);
    const descriptor = (workerId: string, health: string) => ({
      account,
      appId: appId ?? "send-only",
      workerId,
      health,
      features: ["threads", "working", "reactions", "files", "replyFiles", "stream", "audience"],
    });
    if (live) {
      const c = live.connection;
      if (
        c.router !== runId ||
        c.generation !== generation ||
        c.teamId !== account ||
        c.inboundAppId !== appId ||
        c.workspaceId !== workspaceId
      )
        throw denied();
      if (operation === "stop") {
        starts.delete(ctx.projectId);
        live.stop();
      } else live.renew();
      return descriptor(live.workerId, "verified");
    }
    if (operation === "stop") return descriptor(await stopStartup(ctx, runId), "offline");
    if (operation === "status") return descriptor(runId, "offline");
    if (operation !== "start") throw denied();
    const connection: Connection = {
      teamId: account,
      generation,
      workspaceId,
      router: runId,
      ...(appId ? { inboundAppId: appId } : {}),
    };
    const run = await enqueueGateway(ctx, connection);
    if (!run) return descriptor(runId, "offline");
    const current = await ctx.automation.get(run.id);
    const health = (current?.result as { health?: string } | null)?.health;
    return descriptor(
      run.id,
      health ?? (current?.status === "running" || current?.status === "queued" ? "starting" : "offline"),
    );
  },
});

const permit = commandRef<{ id: string }, boolean | "pending">({ extensionId: "pstdio.channels", id: "permit-v1" });
function validPayload(r: DeliveryRequest) {
  switch (r.operation) {
    case "reaction":
      return (
        typeof r.emoji === "string" &&
        emojiName.test(r.emoji) &&
        (r.action === "add" || r.action === "remove") &&
        typeof r.messageTs === "string" &&
        slackMessageId.test(r.messageTs) &&
        slackChannelId.test(r.address.conversation) &&
        !!r.address.thread &&
        slackMessageId.test(r.address.thread) &&
        (!r.working ||
          (r.emoji === "eyes" &&
            r.action === "add" &&
            r.working.teamId === r.address.account &&
            r.working.channelId === r.address.conversation &&
            r.working.threadTs === r.address.thread &&
            r.working.botUserId === r.botUserId &&
            r.working.messageTs === r.messageTs))
      );
    case "post":
      return typeof r.text === "string" && !!r.text.trim();
    case "file":
      return (
        typeof r.eventId === "string" &&
        !!r.eventId &&
        typeof r.fileId === "string" &&
        (r.maxBytes === undefined || (Number.isSafeInteger(r.maxBytes) && r.maxBytes >= 0))
      );
    case "stream":
      return r.action && ["start", "append", "stop"].includes(r.action.kind);
    case "audience":
    case "statusReady":
      return true;
    case "startWorking":
    case "restoreOwner":
    case "stopWorking":
    case "clearReaction":
      return r.event?.teamId === r.address.account && r.event.channelId === r.address.conversation;
    default:
      return false;
  }
}
export const deliverSlack = defineCommand({
  id: "deliver",
  implements: [deliver],
  params: schema,
  title: l10n("provider.deliver", "Deliver to Slack"),
  async run(ctx, { request }) {
    const { runId } = caller(ctx);
    const live = gateways.get(ctx.projectId);
    const r = request as DeliveryRequest;
    if (!r.address || !r.id || !validPayload(r)) throw denied();
    if (!live && (r.operation === "post" || r.operation === "stream")) return { kind: "authorizationPending" as const };
    if (
      !live ||
      live.connection.router !== runId ||
      r.generation !== live.connection.generation ||
      live.connection.teamId !== r.address.account
    )
      throw denied();
    const { working, reactions, transport } = live;
    const target = {
      teamId: r.address.account,
      channelId: r.address.conversation,
      threadTs: r.address.thread,
      generation: r.generation,
      botUserId: r.botUserId,
    };
    const authorize = async () => {
      const result = await ctx.commands.execute(permit, { params: { id: r.id } });
      if (!result.ok || gateways.get(ctx.projectId) !== live) return "pending" as const;
      return result.value;
    };
    switch (r.operation) {
      case "reaction":
        if (r.working) {
          reactions.add(r.working);
          return true;
        }
        return live.reactionTransport.reaction?.({
          target,
          action: r.action,
          emoji: r.emoji,
          protect: working.handles(target.channelId, r.messageTs),
          messageTs: r.messageTs,
          authorize,
        });
      case "post":
        return transport.post({ target, text: r.text, files: r.files, independent: r.independent === true, authorize });
      case "stream":
        return transport.stream?.({ target, action: r.action, authorize });
      case "audience":
        return transport.audience?.(target);
      case "file": {
        const result = await transport.slackFile?.({
          target,
          fileId: r.fileId,
          maxBytes: r.maxBytes,
          authorize: r.maxBytes === undefined ? undefined : authorize,
        });
        if (result?.kind === "file") {
          const { data, ...metadata } = result;
          return data ? { ...metadata, data: Buffer.from(data).toString("base64") } : metadata;
        }
        return result;
      }
      case "startWorking":
        working.startWorking(r.event);
        break;
      case "restoreOwner":
        working.restoreOwner(r.event);
        break;
      case "stopWorking":
        working.stopWorking(r.event, r.posted);
        break;
      case "clearReaction":
        reactions.remove(r.event);
        break;
      case "statusReady":
        working.statusReady();
        break;
      default:
        throw denied();
    }
    return true;
  },
});
