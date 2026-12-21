import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { readAgentRequest } from "./agent-target";
import type { Operation } from "./contracts";
import {
  type DeliveryAuthorization,
  type DeliveryTransport,
  maxSlackFileBytes,
  type PostResult,
  type SlackFileResult,
  type SlackTarget,
  uploadTimestamp,
} from "./delivery";
import { type Inbound, readBinding } from "./inbound-store";
import { outboundWorker, ownsGateway } from "./outbound";
import {
  accountOf,
  conversationOf,
  describeConnection,
  installation,
  installed,
  opaque,
  providerOf,
  slack,
  worker,
} from "./providers";
import { type Connection, type Health, readConnection } from "./store";
import { reactionRoutes } from "./task-reaction";

const addressConversation = (target: SlackTarget) => conversationOf(target.channelId);
type Permit = () => Promise<DeliveryAuthorization>;
const permits = new Map<string, { run: string; project: string; remaining: number; check: Permit }>();
export const permit = defineCommand({
  id: "permit-v1",
  title: l10n("providers.permit", "Confirm delivery permission"),
  params: { id: params.text({ required: true }) },
  async run(ctx, { id }) {
    const caller = worker(ctx, "pstdio.channels.command.supervise");
    const pending = permits.get(id);
    if (ctx.signal.aborted || !pending || pending.project !== ctx.projectId || pending.run !== caller.runId)
      return false;
    if (--pending.remaining === 0) permits.delete(id);
    return pending.check();
  },
});

export function postResult(value: unknown): PostResult {
  if (value && typeof value === "object" && "kind" in value) {
    switch (value.kind) {
      case "delivered":
        if ("messageId" in value && opaque(value.messageId))
          return { kind: "delivered", messageId: value.messageId, ...uploadTimestamp(value) };
        break;
      case "accessDenied":
      case "authorizationPending":
      case "rejected":
        return { kind: value.kind };
      case "rateLimited":
        if (
          "retryAfterMs" in value &&
          typeof value.retryAfterMs === "number" &&
          Number.isSafeInteger(value.retryAfterMs) &&
          value.retryAfterMs >= 0
        )
          return { kind: "rateLimited", retryAfterMs: value.retryAfterMs };
    }
  }
  return { kind: "uncertain" };
}

function fileResult(result: object & { kind: unknown }, maxBytes?: number): SlackFileResult {
  if (
    result.kind === "file" &&
    "size" in result &&
    typeof result.size === "number" &&
    Number.isSafeInteger(result.size) &&
    result.size >= 0 &&
    result.size <= (maxBytes ?? Number.MAX_SAFE_INTEGER) &&
    "name" in result &&
    opaque(result.name) &&
    "mimeType" in result &&
    (result.mimeType === null || typeof result.mimeType === "string")
  ) {
    const data =
      "data" in result && typeof result.data === "string" && maxBytes !== undefined && maxBytes <= maxSlackFileBytes
        ? Buffer.from(result.data, "base64")
        : undefined;
    if (maxBytes !== undefined && data?.length !== result.size) return { kind: "unavailable" };
    return { kind: "file", name: result.name, mimeType: result.mimeType, size: result.size, data };
  }
  if (result.kind === "unavailable" && "reason" in result && result.reason === "missing_scope")
    return { kind: "unavailable", reason: "missing_scope" };
  return { kind: "unavailable" };
}
export const providerTransport = (
  ctx: CommandContext,
  running: Connection,
  api: Awaited<ReturnType<typeof describeConnection>>,
) => {
  const { features } = api.info;
  const send = async (target: SlackTarget, payload: Operation, authorize?: Permit) => {
    if (target.teamId !== running.teamId || target.generation !== running.generation)
      throw new Error("Stale provider request.");
    const id = crypto.randomUUID();
    const address = {
      account: accountOf(target.teamId),
      conversation: conversationOf(target.channelId),
      thread: running.threads === false ? undefined : target.threadTs,
    };
    const request = { id, address, generation: running.generation, botUserId: target.botUserId, ...payload };
    if (authorize && running.runId)
      permits.set(id, {
        run: running.runId,
        project: ctx.projectId,
        remaining: payload.operation === "post" && payload.files ? 2 : 1,
        check: authorize,
      });
    try {
      const outcome = await ctx.commands.execute(api.write, { params: { request } });
      return outcome.ok ? outcome.value : undefined;
    } finally {
      permits.delete(id);
    }
  };
  const write = async (target: SlackTarget, payload: Operation, authorize?: Permit) => {
    if (
      target.threadTs &&
      !features.includes("threads") &&
      (running.threads !== false || target.threadTs !== addressConversation(target))
    )
      return { kind: "accessDenied" } as const;
    if (authorize) {
      const allowed = await authorize();
      if (allowed !== true) return { kind: allowed === false ? "accessDenied" : "authorizationPending" } as const;
    }
    return postResult(await send(target, payload, authorize));
  };
  const transport: DeliveryTransport = {
    post: ({ target, text, files, authorize, independent, deliveryId, sourceRevision }) => {
      if (files && (!features.includes("replyFiles") || providerOf(target.teamId) !== slack || !authorize))
        return Promise.resolve({ kind: "rejected" as const });
      return write(
        target,
        { operation: "post", text, ...(files ? { files } : {}), independent, deliveryId, sourceRevision },
        authorize,
      );
    },
  };
  if (features.includes("stream"))
    transport.stream = ({ target, action, authorize }) => write(target, { operation: "stream", action }, authorize);
  if (features.includes("audience") || providerOf(running.teamId) === slack) {
    transport.audience = async (target) => {
      const result = await send(target, { operation: "audience" });
      return typeof result === "boolean" ? result : "pending";
    };
  }
  if (features.includes("files")) {
    transport.slackFile = async ({ target, eventId, fileId, maxBytes, authorize }) => {
      const result = await send(target, { operation: "file", eventId, fileId, maxBytes }, authorize);
      if (!result || typeof result !== "object" || !("kind" in result)) return { kind: "retry" };
      if (result.kind === "rateLimited") {
        const parsed = postResult(result);
        if (parsed.kind === "rateLimited") return parsed;
      }
      if (result.kind === "retry") return { kind: "retry" };
      return fileResult(result, maxBytes);
    };
  }
  const workingIds = new Set<string>();
  let restoring = true;
  let tail = Promise.resolve();
  const status = (
    operation: "startWorking" | "restoreOwner" | "stopWorking" | "clearReaction" | "statusReady",
    inbound?: Inbound,
    posted?: boolean,
  ) => {
    const event = inbound && {
      id: inbound.id,
      teamId: inbound.teamId,
      channelId: inbound.channelId,
      threadTs: inbound.threadTs,
      messageTs: inbound.messageTs,
      botUserId: inbound.botUserId,
      ...(inbound.supervisor && (inbound.requestId || inbound.status === "submitting") ? { supervisor: true } : {}),
    };
    const target = { teamId: running.teamId, generation: running.generation, channelId: event?.channelId ?? "" };
    tail = tail
      .then(async () => {
        if (operation === "statusReady") await send(target, { operation });
        else if (event) {
          if (
            operation === "startWorking" &&
            inbound?.supervisor &&
            features.includes("reactions") &&
            providerOf(running.teamId) === slack
          ) {
            await send(
              { ...target, threadTs: event.threadTs, botUserId: event.botUserId },
              { operation: "reaction", action: "add", emoji: "eyes", messageTs: event.messageTs, working: event },
            );
          }
          await send(target, { operation, event, posted });
        }
      })
      .catch(() => ctx.logger.warn("Provider status unavailable."));
  };
  const callbacks = features.includes("working")
    ? {
        workingIds,
        restoring: () => restoring,
        statusReady() {
          if (restoring) status("statusReady");
          restoring = false;
        },
        startWorking(event: Inbound) {
          workingIds.add(event.id);
          status("startWorking", event);
        },
        restoreOwner(event: Inbound) {
          workingIds.add(event.id);
          status("restoreOwner", event);
        },
        stopWorking(event: Inbound, posted?: boolean) {
          workingIds.delete(event.id);
          status("stopWorking", event, posted);
        },
        clearReaction(event: Inbound) {
          status("clearReaction", event);
        },
      }
    : {};
  const reactions = {
    runId: running.runId ?? "",
    async send(
      event: Inbound,
      reaction: Extract<Operation, { operation: "reaction" }>,
      permit: () => Promise<boolean>,
    ) {
      const authorize = async () => {
        if (ctx.signal.aborted || !(await permit())) return false;
        const { value: binding } = await readBinding(ctx.storage, event.channelId);
        if (!binding || binding.generation !== event.generation) return false;
        const receipt = binding.agentTarget
          ? await readAgentRequest(ctx, event, binding)
          : await ctx.sessions.submissions.get({ key: `slack:${event.id}:${event.generation}` });
        return (
          receipt?.requestId === event.requestId &&
          receipt?.sessionId === event.sessionId &&
          receipt?.projectId === ctx.projectId &&
          receipt?.deviceId === running.deviceId &&
          (receipt?.status === "running" || receipt?.status === "awaiting-input") &&
          (await permit())
        );
      };
      return postResult(await send({ ...event, generation: running.generation }, reaction, authorize));
    },
  };
  return { transport, callbacks, reactions };
};

export const runProvider = async (
  ctx: CommandContext,
  running: Connection,
  report: (health: Health, workerId?: string, installation?: string) => Promise<Connection | undefined>,
) => {
  const subject = worker(ctx, "pstdio.channels.command.supervise");
  if (subject.runId !== running.runId || subject.deviceId !== running.deviceId) return;
  let health: Health = "offline";
  try {
    if (!(await installation(ctx, providerOf(running.teamId)))) {
      health = "provider_unavailable";
      return;
    }
    let api = await describeConnection(ctx, running, "start");
    const deadline = Date.now() + 45000;
    while (api.info.health === "starting" && Date.now() < deadline && !ctx.signal.aborted) {
      await Bun.sleep(500);
      api = await describeConnection(ctx, running, "start");
    }
    const { workerId, health: state } = api.info;
    if (state !== "verified") {
      if (
        state === "credential_unavailable" ||
        state === "wrong_workspace" ||
        state === "workspace_unavailable" ||
        state === "offline"
      )
        health = state;
      return;
    }
    health = "offline";
    const revision = await installation(ctx, providerOf(running.teamId));
    if (!revision) {
      health = "provider_unavailable";
      return;
    }
    const verified = await report("verified", workerId, revision);
    if (!verified) return;
    running = verified;
    const { transport, callbacks, reactions } = providerTransport(ctx, running, api);
    const heartbeatMs = 15_000;
    let nextHeartbeat = 0;
    let stopped = false;
    const check = async (background: boolean) => {
      if (background) {
        const current = await readConnection(ctx.storage, running.teamId);
        if (stopped || ctx.signal.aborted || !ownsGateway(current.value, running)) return false;
      }
      nextHeartbeat = Date.now() + heartbeatMs;
      const current = await describeConnection(ctx, running, "status").catch(() => null);
      if (!(await installed(ctx, providerOf(running.teamId), revision))) {
        stopped = true;
        health = "provider_unavailable";
        return false;
      }
      stopped ||= current?.info.health !== "verified" || current.info.workerId !== workerId;
      return !stopped;
    };
    let checking: Promise<boolean> | undefined;
    const active = async (idle: boolean | "heartbeat" = false) => {
      if (stopped || ctx.signal.aborted) return false;
      if (checking) return checking;
      if (idle && Date.now() < nextHeartbeat) return true;
      checking = check(idle === "heartbeat").finally(() => {
        checking = undefined;
      });
      return checking;
    };
    // A file download can outlast the gateway lease while the worker awaits its receipt.
    const heartbeat = setInterval(() => {
      void active("heartbeat").catch(() => {
        stopped = true;
      });
    }, heartbeatMs);
    try {
      if (providerOf(running.teamId) === slack && api.info.features.includes("reactions"))
        reactionRoutes.set(ctx.projectId, reactions);
      await outboundWorker({ ...ctx, ...callbacks }, running, transport, ctx.signal, active);
    } finally {
      if (reactionRoutes.get(ctx.projectId) === reactions) reactionRoutes.delete(ctx.projectId);
      clearInterval(heartbeat);
      stopped = true;
    }
  } catch {
    ctx.logger.warn("Channel provider unavailable.");
  } finally {
    if (!ctx.signal.aborted) await report(health);
    await describeConnection(ctx, running, "stop").catch(() => undefined);
  }
};
