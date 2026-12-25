import { type CommandContext, commandRef, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { isHostBusy, lookupSupervisor } from "./agent-target";
import { alertSource } from "./alert-thread";
import { channelError, destinationSource, requireTaskAuthority } from "./authorization";
import type { ReplyFile } from "./contracts";
import type { Delivery } from "./delivery";
import { allowsInbound, type Binding, type Inbound, readBinding, readInbound } from "./inbound-store";
import { planSkipped, planStepIds } from "./plan-opening";
import { postReceipt } from "./post-result";
import { snapshotFiles } from "./reply-files";
import { ownerOf } from "./request-owner";
import {
  type Connection,
  channelsChanged,
  connectionDeliveryGeneration,
  deliveryJournal,
  readConnection,
  readDestination,
  stageDelivery,
} from "./store";
import { alertRoute } from "./supervisor-alerts";

type Run = { agentId: string; runId: string; routineId?: string; routineRevision?: string; occurrenceId?: string };
const supervisor = commandRef<Record<string, never>, Run | null>({ extensionId: "pstdio.agents", id: "posting-run" });
const routine = commandRef<
  { routineId: string },
  { id: string; enabled: boolean; agentEnabled: boolean; revision: string; agentId: string; deviceId: string }
>({ extensionId: "pstdio.agents", id: "routines.show" });

const denied = () => channelError("access_denied", "Post from a Slack or Supervisor request on the connected device.");
const unavailable = () =>
  channelError("channel_unavailable", "Choose an active Slack source and check its Supervisor target.");
const invalid = () => channelError("invalid_delivery", "Provide one message of up to 3,000 characters.");
const digest = (fields: unknown[]) => Bun.CryptoHasher.hash("sha256", JSON.stringify(fields), "hex");

async function inboundRoute(ctx: CommandContext, connection: Connection, event: Inbound) {
  const { value: source, record } = await readBinding(ctx.storage, event.channelId);
  if (
    !source?.enabled ||
    source.generation !== event.generation ||
    source.workspaceId !== connection.workspaceId ||
    source.teamId !== connection.teamId ||
    source.appId !== connection.inboundAppId ||
    !allowsInbound(source, event)
  )
    throw unavailable();
  if (source.agentTarget) {
    const { agentId, revision } = source.agentTarget;
    const current = await lookupSupervisor(ctx, {
      agentId,
      channelId: source.channelId,
      appId: source.appId,
      teamId: source.teamId,
    });
    if (current.enabled === false || current.revision !== revision) throw unavailable();
  }
  return { source, revision: record.revision };
}

async function routeFor(ctx: CommandContext, connection: Connection, sessionId: string, requestId: string) {
  const { value: event } = await ownerOf(ctx.storage, requestId, { sessionId });
  if (event) {
    if (event.status !== "submitted" || event.requestId !== requestId || event.sessionId !== sessionId) throw denied();
    return { ...(await inboundRoute(ctx, connection, event)), event, run: undefined };
  }
  const result = await ctx.commands.execute(supervisor, { params: {} });
  if (!result.ok || !result.value?.agentId || !result.value.runId) throw denied();
  const route = await alertRoute(ctx, connection, result.value.agentId).catch(() => null);
  if (!route || typeof route === "string") throw unavailable();
  return { ...route, run: result.value, event: undefined };
}

async function destination(
  ctx: CommandContext,
  connection: Connection,
  source: Binding,
  subject: NonNullable<Delivery["grantSubject"]>,
  alias?: string,
) {
  if (alias === undefined)
    return {
      channelId: source.channelId,
      channelName: source.channelName,
      destinationRevision: undefined,
      targetSourceRevision: undefined,
    };
  const refused = () => channelError("target_not_allowed", "Choose a post target approved for this source.");
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(alias)) throw refused();
  const { value, record } = await readDestination(ctx.storage, alias);
  if (
    !value ||
    value.alias !== alias ||
    value.teamId !== source.teamId ||
    (!source.postTargets?.includes(alias) && value.channelId !== source.channelId)
  )
    throw refused();
  const { revision, error } = await destinationSource(ctx.storage, connection, value, subject);
  if (error) throw refused();
  return {
    channelId: value.channelId,
    channelName: value.channelName,
    destinationRevision: record.revision,
    ...(revision ? { targetSourceRevision: revision } : {}),
  };
}

export async function postAllowed(ctx: CommandContext, delivery: Delivery) {
  const { post, grantSubject: subject, target } = delivery;
  if (!post || subject?.kind !== "session-request") return false;
  const { value: connection } = await readConnection(ctx.storage, target.teamId);
  if (
    !connection?.desired ||
    !connection.runId ||
    connection.deviceId !== subject.deviceId ||
    connection.teamId !== target.teamId ||
    connectionDeliveryGeneration(connection) !== target.generation
  )
    return false;
  const binding = await checkRoute(ctx, connection, delivery);
  if (binding === "pending") return binding;
  if (
    !binding ||
    typeof binding === "string" ||
    binding.source.channelId !== post.source ||
    binding.revision !== delivery.sourceRevision
  )
    return false;
  const current = await destination(ctx, connection, binding.source, subject, post.alias).catch(() => null);
  return (
    !!current &&
    current.channelId === target.channelId &&
    current.destinationRevision === post.destinationRevision &&
    current.targetSourceRevision === post.targetSourceRevision
  );
}

export const post = defineCommand({
  id: "post",
  cli: true,
  title: l10n("post.title", "Post a message from this request"),
  params: {
    files: params.json<string[]>(),
    target: params.text(),
    message: params.markdown(),
    messageFile: params.text(),
    key: params.text(),
  },
  async run(ctx, input) {
    const { id, target } = await enqueuePost(ctx, input);
    const { receipt, uploadTs } = await postReceipt(ctx, id);
    return { id, target, status: "delivered" as const, receipt, ...(uploadTs ? { messageTs: uploadTs } : {}) };
  },
});

export async function enqueuePost(
  ctx: CommandContext,
  {
    message,
    messageFile,
    key,
    target,
    files: paths,
  }: { message?: string; messageFile?: string; key?: string; target?: string; files?: string[] },
) {
  const { subject, deviceId } = requireTaskAuthority(ctx);
  if (subject.kind !== "session-request") throw denied();
  if ((message === undefined) === (messageFile === undefined)) throw invalid();
  const { value: connection } = await readConnection(ctx.storage);
  if (!connection?.desired || !connection.runId || !connection.inboundAppId) throw unavailable();
  if (connection.deviceId !== deviceId) throw denied();
  const { sessionId, requestId } = subject;
  const route = await routeFor(ctx, connection, sessionId, requestId);
  const { source, event } = route;
  const selected = await destination(ctx, connection, source, subject, target);
  const text = messageFile ? await ctx.files.readText(messageFile) : message;
  if (!text?.trim() || text.length > 3000) throw invalid();
  const files = paths === undefined ? undefined : await snapshotFiles(ctx, source.teamId, paths);
  const id = `post-${digest([sessionId, requestId, key ?? digest(files ? [target, text, files] : [target, text])])}`;
  const { channelId } = selected;
  const channelName = `#${(selected.channelName ?? channelId).replace(/^#/, "")}`;
  const threadTs = target ? undefined : event?.threadTs;
  const saved = await queuePost(ctx, connection, route, selected, subject, id, text, channelName, target, files);
  await ctx.events.emit(channelsChanged, { section: "deliveries" });
  return {
    id,
    target: { alias: target ?? channelName.slice(1), channelName, threadTs: threadTs ?? null },
    status: saved.status,
  };
}

export async function waitingForPosts(ctx: CommandContext, event: Inbound) {
  const page = await ctx.storage.records.query({
    index: "deliveries",
    fields: ["id"],
    limit: 1,
    where: {
      all: [
        { field: "inboundId", op: "eq", value: event.id },
        {
          any: [
            { field: "status", op: "eq", value: "queued" },
            { field: "status", op: "eq", value: "sending" },
            {
              all: [
                { field: "status", op: "eq", value: "failed" },
                { field: "retryAt", op: "notEmpty" },
              ],
            },
          ],
        },
      ],
    },
  });
  return page.records.length > 0;
}

async function checkRoute(ctx: CommandContext, connection: Connection, delivery: Delivery) {
  const { post, grantSubject: subject, target } = delivery;
  if (!post || subject?.kind !== "session-request") return false;
  if (post.inboundId) {
    const { value: event } = await readInbound(ctx.storage, post.inboundId);
    if (
      !event ||
      event.sessionId !== subject.sessionId ||
      event.requestId !== subject.requestId ||
      event.joinedId ||
      !["submitted", "replying", "completed"].includes(event.status) ||
      (!post.alias && event.threadTs !== target.threadTs)
    )
      return false;
    const binding = await inboundRoute(ctx, connection, event).catch((error) =>
      isHostBusy(error) ? ("pending" as const) : null,
    );
    if (binding === "pending") return binding;
    if (binding && (await planPending(ctx, event, subject.requestId))) return "pending" as const;
    return binding;
  }
  if (!post.agentId) return false;
  if (post.routineId) {
    const current = await ctx.commands.execute(routine, { params: { routineId: post.routineId } }).catch(() => null);
    if (!current?.ok) return "pending" as const;
    const r = current.value;
    if (
      !r?.enabled ||
      !r.agentEnabled ||
      r.id !== post.routineId ||
      r.revision !== post.routineRevision ||
      r.deviceId !== connection.deviceId ||
      r.agentId !== post.agentId
    )
      return false;
  }
  return alertRoute(ctx, connection, post.agentId).catch(() => "pending" as const);
}

async function planPending(ctx: CommandContext, event: Inbound, requestId: string) {
  if (event.status !== "completed") {
    const id = planStepIds(event, requestId).plan;
    const plan = await deliveryJournal(ctx.storage).read(id);
    if (!plan && !(await ctx.storage.records.read(planSkipped(ctx, id))).exists) return true;
    if (
      plan &&
      (plan.status === "sending" || plan.status === "queued" || (plan.status === "failed" && plan.retryAt !== null))
    )
      return true;
  }
}

async function queuePost(
  ctx: CommandContext,
  connection: Connection,
  route: Awaited<ReturnType<typeof routeFor>>,
  selected: Awaited<ReturnType<typeof destination>>,
  subject: Extract<Delivery["grantSubject"], { kind: "session-request" }>,
  id: string,
  text: string,
  channelName: string,
  target?: string,
  files?: ReplyFile[],
) {
  const { source, revision, event, run } = route;
  const { channelId, destinationRevision, targetSourceRevision } = selected;
  const threadTs = target ? undefined : event?.threadTs;
  const agentId = run?.agentId ?? source.agentTarget?.agentId;
  const grantId = run?.runId ?? event!.id;
  return stageDelivery(
    ctx.storage,
    {
      id,
      revision: 1,
      grantId,
      grantSubject: subject,
      grantRevision: revision,
      sourceRevision: revision,
      destination: target ?? channelId,
      target: {
        channelId,
        teamId: source.teamId,
        generation: connectionDeliveryGeneration(connection),
        ...(threadTs ? { threadTs } : {}),
        ...(threadTs && event?.botUserId ? { botUserId: event.botUserId } : {}),
      },
      post: {
        channelName,
        source: source.channelId,
        ...(agentId ? { agentId } : {}),
        ...(event ? { inboundId: event.id } : {}),
        ...(target ? { alias: target, destinationRevision } : {}),
        ...(targetSourceRevision ? { targetSourceRevision } : {}),
        ...(run?.routineId ? { routineId: run.routineId, routineRevision: run.routineRevision } : {}),
        ...(run?.occurrenceId ? { occurrenceId: run.occurrenceId } : {}),
      },
      ...(run?.occurrenceId && channelId === source.channelId ? { alertSource: alertSource(source) } : {}),
      status: "queued",
      attempts: 0,
      receipt: null,
      error: null,
      retryAt: null,
      createdAt: Date.now(),
    },
    text,
    files,
  );
}
