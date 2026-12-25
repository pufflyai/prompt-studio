import {
  type CommandContext,
  defineCommand,
  defineHook,
  type ExtensionContextBase,
  eventRef,
  l10n,
  params,
} from "@pstdio/sdk/extensions";
import { z } from "zod";
import { AgentOff } from "./agent-state";
import { changed } from "./events";
import { agentRef, agentSchema, loadAgent, profileGeneration, profileSlot, projectSupervisor } from "./profiles";
import { loadRoutine } from "./routine-store";
import { loadRun } from "./run-schema";
import { hash, markdownFile, newItem, readMarkdown, StaleRevision, saveRecords, stageMarkdown } from "./storage";

type Request = { sessionId: string; requestId: string };
const denied = () => Object.assign(new Error("Post from the current Supervisor request."), { code: "access_denied" });
function caller(ctx: CommandContext) {
  const authority = ctx.invocation.authority;
  const subject = authority?.subject;
  if (
    authority?.version !== 1 ||
    authority.projectId !== ctx.projectId ||
    subject?.kind !== "session-request" ||
    subject.deviceId !== authority.deviceId
  )
    throw denied();
  return subject;
}

async function currentRun(ctx: CommandContext, subject: ReturnType<typeof caller>) {
  const page = await ctx.storage.records.query({
    kind: "agent-runs",
    where: { sessionId: subject.sessionId, requestId: subject.requestId },
    limit: 2,
  });
  if (page.rows.length !== 1) return;
  const run = (await loadRun(ctx.storage, String(page.rows[0]!.value.id)))?.run;
  if (
    !run ||
    run.projectId !== ctx.projectId ||
    run.deviceId !== subject.deviceId ||
    run.triggerKind === "learning" ||
    run.status !== "submitted" ||
    !run.admissionKey
  )
    throw denied();
  const receipt = await ctx.sessions.submissions.get({ key: run.admissionKey });
  if (
    !receipt ||
    receipt.sessionId !== subject.sessionId ||
    receipt.requestId !== subject.requestId ||
    receipt.deviceId !== subject.deviceId ||
    receipt.projectId !== ctx.projectId ||
    !["running", "awaiting-input"].includes(receipt.status)
  )
    throw denied();
  const { agent } = await loadAgent(ctx.storage, run.agentId);
  if (!agent.enabled || agent.deleting || agent.deviceId !== subject.deviceId) throw denied();
  let occurrenceId: string | null = null;
  if (run.triggerKind === "routine") {
    if (!run.routineId) throw denied();
    const { routine } = await loadRoutine(ctx, run.routineId);
    occurrenceId = routine.activeOccurrenceId;
    if (
      !occurrenceId ||
      !routine.enabled ||
      routine.agentId !== run.agentId ||
      routine.revision !== run.routineRevision
    )
      throw denied();
  }
  return {
    agentId: run.agentId,
    runId: run.id,
    ...(occurrenceId ? { occurrenceId, routineId: run.routineId, routineRevision: run.routineRevision } : {}),
  };
}

export const postingRun = defineCommand({
  id: "posting-run",
  title: l10n("agents.postingRun", "Resolve current Supervisor request"),
  params: {},
  async run(ctx) {
    return (await currentRun(ctx, caller(ctx))) ?? null;
  },
});

const posts = z.array(
  z.object({
    id: z.string(),
    text: z.string(),
    createdAt: z.number(),
    sentTo: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("activity") }),
      z.object({ kind: z.literal("slack"), channel: z.string() }),
    ]),
  }),
);
type Post = z.infer<typeof posts>[number];
async function readThread(ctx: ExtensionContextBase, agentId: string, request: Request) {
  const key = await hash(JSON.stringify([agentId, request.sessionId, request.requestId]));
  const slot = newItem(ctx.storage.records, `activity-posts:${key}`);
  const record = await ctx.storage.records.get(slot.id);
  const items = record ? posts.parse(JSON.parse(await readMarkdown(ctx.storage, markdownFile(record)))) : [];
  return { target: record ?? slot, items };
}
export async function readPosts(
  ctx: ExtensionContextBase,
  agentId: string,
  sessionId?: string | null,
  requestId?: string,
) {
  if (!sessionId || !requestId) return;
  const { items } = await readThread(ctx, agentId, { sessionId, requestId });
  return items.length ? items.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)) : undefined;
}

async function append(ctx: ExtensionContextBase, agentId: string, request: Request, post: Post) {
  let profile = await loadAgent(ctx.storage, agentId);
  const generation = profileGeneration(profile.agent);
  for (;;) {
    if (profileGeneration(profile.agent) !== generation) throw denied();
    if (!profile.agent.enabled) throw new AgentOff();
    const { target, items } = await readThread(ctx, agentId, request);
    const prior = items.find((item) => item.id === post.id);
    if (prior) {
      if (prior.text !== post.text) throw new Error("This post key already has a different message.");
      break;
    }
    const asset = await stageMarkdown(ctx.storage, JSON.stringify([...items, post]));
    try {
      await saveRecords(ctx.storage, [{ target, replace: { agentId }, asset }], [profile.record]);
      break;
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
      profile = await loadAgent(ctx.storage, agentId);
    }
  }
  await changed(ctx, agentId);
}

async function linkedAgent(ctx: ExtensionContextBase, sessionId: string, deviceId: string) {
  const agent = await projectSupervisor(ctx.storage);
  if (!agent || agent.deleting || agent.deviceId !== deviceId) return;
  const page = await ctx.sessions.query({ anchor: agentRef(ctx, agent), ids: [sessionId], limit: 1 });
  if (page.items[0]?.id !== sessionId) return;
  return (await loadAgent(ctx.storage, agent.id)).agent;
}
export const activityPost = defineCommand({
  id: "activity.post",
  cli: { path: ["activity", "post"] },
  title: l10n("agents.activityPost", "Post to this Supervisor conversation"),
  params: { message: params.markdown({ required: true }), key: params.text() },
  async run(ctx, { message, key }) {
    const subject = caller(ctx);
    const run = await currentRun(ctx, subject);
    const linked = run ? undefined : await linkedAgent(ctx, subject.sessionId, subject.deviceId);
    const agentId = run?.agentId ?? (linked?.enabled ? linked.id : undefined);
    if (!agentId) throw denied();
    if (!message.trim() || message.length > 3000)
      throw Object.assign(new Error("Enter a message of up to 3,000 characters."), { code: "invalid_delivery" });
    const id = await hash(JSON.stringify([subject.sessionId, subject.requestId, key ?? message]));
    await append(ctx, agentId, subject, { id, text: message, createdAt: Date.now(), sentTo: { kind: "activity" } });
    return { id };
  },
});

async function mirrorAgent(ctx: ExtensionContextBase, id: string) {
  const { record } = await profileSlot(ctx.storage, id);
  if (!record || record.value.retired) return;
  return agentSchema.parse(record.value);
}

const posted = eventRef<
  Request & { agentId?: string; deviceId: string; postId: string; channelName: string; text: string; createdAt: number }
>({ extensionId: "pstdio.channels", id: "posted" });
export const mirrorPost = defineHook({
  id: "activity.slack",
  event: posted,
  async run(ctx, event) {
    const agent = event.agentId
      ? await mirrorAgent(ctx, event.agentId)
      : await linkedAgent(ctx, event.sessionId, event.deviceId);
    if (!agent || agent.deleting || agent.deviceId !== event.deviceId) return;
    // A disabled linked session still owns this post. Leave it pending for recovery.
    if (!agent.enabled) throw new AgentOff();
    await append(ctx, agent.id, event, {
      id: event.postId,
      text: event.text,
      createdAt: event.createdAt,
      sentTo: { kind: "slack", channel: event.channelName },
    });
  },
});
