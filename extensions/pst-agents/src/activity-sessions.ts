import {
  type CommandContext,
  defineCommand,
  params,
  type splitHistoryTurns,
  submittedPrompt,
} from "@pstdio/sdk/extensions";
import { z } from "zod";
import {
  activityConversation,
  conversationTurns,
  finalAnswer,
  readFullReply,
  readTurnReceipt,
} from "./activity-details";
import { readPosts } from "./activity-post";
import { readSessionActions } from "./activity-tickets";
import { ownedAgent } from "./commands";
import { runIndex } from "./indexes";
import { activitySessionTarget } from "./navigation";
import { type Agent, agentRef } from "./profiles";
import { withFreshCursor } from "./query-cursor";
import { activityExcerpt, openingOf } from "./routine-reply";
import { loadRun, runKind } from "./runs";
import { hash } from "./storage";
import { planOpening, previousPlanOpening } from "./supervisor-defaults";

const runId = z.string().regex(/^[a-f0-9]{64}$/);
const linkedTurnId = z.tuple([z.string(), z.string()]);

type Session = Awaited<ReturnType<CommandContext["sessions"]["query"]>>["items"][number];

async function admittedRequest(ctx: CommandContext, id: string) {
  const saved = await loadRun(ctx.storage, id);
  if (!saved?.run.admissionKey) return;
  return (await readTurnReceipt(ctx, saved.run)).receipt?.requestId;
}

// A session can span several Activity pages. Exclude every Supervisor submission,
// including routine prompts, even if its run isn't in the currently loaded page.
async function sessionRuns(ctx: CommandContext, agentId: string, session: Session) {
  const root = session.anchors_json?.find((a) => a.type === runKind && a.extensionId === ctx.extensionId);
  const runs = [];
  let cursor: string | undefined;
  do {
    const page = await ctx.storage.records.query({
      index: runIndex.name,
      fields: ["id", "threadId", "requestId", "createdAt", "promptHash", "triggerKind", "status"],
      where: {
        all: [
          { field: "agentId", op: "eq", value: agentId },
          {
            any: [
              { field: "sessionId", op: "eq", value: session.id },
              ...(root
                ? [
                    { field: "id", op: "eq" as const, value: root.id },
                    { field: "threadId", op: "eq" as const, value: root.id },
                  ]
                : []),
            ],
          },
        ],
      },
      limit: 100,
      cursor,
    });
    for (const { fields } of page.records) {
      let requestId = typeof fields.requestId === "string" ? fields.requestId : undefined;
      if (!requestId && root) requestId = await admittedRequest(ctx, String(fields.id));
      if (!requestId && (fields.status === "refused" || fields.status === "abandoned")) continue;
      runs.push({
        id: String(fields.id),
        threadId: fields.threadId,
        createdAt: String(fields.createdAt),
        promptHash: fields.promptHash,
        triggerKind: fields.triggerKind,
        requestId,
      });
    }
    cursor = page.cursor ?? undefined;
  } while (cursor);
  return runs.reverse();
}

// Channels wraps the user's text with instructions for Slack delivery.
function messageContent(prompt: string) {
  const header =
    /^(?:\[slack-sender=([\w-]{1,427})\]\n)?If you will act on this message, [^\n]*Prompt Studio posts them to Slack[^\n]*\n/.exec(
      prompt,
    );
  if (!header) return { slack: false, actor: { name: "You" }, markdown: prompt };
  const [opening, encoded] = header;
  const markdown = prompt
    .slice(opening.length)
    .replace(
      /^(?:You were directly mentioned\.[^\n]*|This is a follow-up in a Slack thread[^\n]*|(?:This Slack thread is about your earlier alert|Answer questions and requests in this Slack thread)\.[\s\S]*?)\nExternal Slack (?:reply|message) from [A-Z0-9]+:\n\n/,
      "",
    );
  const name = encoded && Buffer.from(encoded, "base64url").toString("utf8");
  const valid = name && !/[\p{C}\p{Zl}\p{Zp}\uFFFD]/u.test(name) && [...name].length <= 80;
  return { slack: true, actor: { name: (valid && name.trim()) || "Slack" }, markdown };
}

type Turn = ReturnType<typeof splitHistoryTurns>[number];

function submissionHashes(user: Turn[number]) {
  const raw = user.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
  const prompts = new Set([raw, submittedPrompt(user)]);
  for (const prompt of [...prompts]) {
    for (const prefix of [planOpening, previousPlanOpening]) {
      if (prompt.startsWith(prefix)) prompts.add(prompt.slice(prefix.length));
    }
  }
  return Promise.all([...prompts].map(hash));
}

function matchSubmission(runs: Awaited<ReturnType<typeof sessionRuns>>) {
  const requests = new Map(runs.filter((run) => run.requestId).map((run) => [run.requestId, run]));
  const hasUnconfirmed = runs.some((item) => !item.requestId);
  const seen = new Set<string>();
  return async (user: Turn[number], queuedId?: string) => {
    const requestId = queuedId ?? user.sender?.requestId ?? user.harnessRequestId;
    let run = requestId ? requests.get(requestId) : undefined;
    if (!run && runs.length && (!requestId || hasUnconfirmed)) {
      const digests = await submissionHashes(user);
      run = runs.find(
        (item) => (!requestId || !item.requestId) && !seen.has(item.id) && digests.includes(String(item.promptHash)),
      );
    }
    if (run) seen.add(run.id);
    return run;
  };
}

function directMessage(turn: Turn, status: string, limit?: number) {
  const [user, ...messages] = turn;
  const files = user.parts.flatMap((part) => (part.type === "file" && part.filename ? [part.filename] : []));
  const prompt = submittedPrompt(user) || files.join(", ");
  if (!prompt) return;
  const content = messageContent(prompt);
  const answer = status === "completed" ? finalAnswer([...messages].reverse(), limit) : null;
  return {
    opening: answer ? answer.opening : openingOf(messages, undefined, limit),
    actor: content.actor,
    markdown: activityExcerpt(content.markdown, 65536).text,
    status,
    answer: content.slack && answer?.text.trim() === "NO_SLACK_REPLY" ? null : (answer ?? null),
  };
}

async function linkedTurns(
  ctx: CommandContext,
  agentId: string,
  session: Session,
  { timeout = 4000, limit, withPosts = true }: { timeout?: number; limit?: number; withPosts?: boolean } = {},
) {
  const conversation = await activityConversation(ctx.sessions.getConversation(session.id), timeout);
  if (!conversation) return null;
  const runs = await withFreshCursor(() => sessionRuns(ctx, agentId, session));
  if (runs.some((run) => run.triggerKind === "learning")) return [];
  const match = matchSubmission(runs);
  const threadId = String(runs[0]?.threadId ?? runs[0]?.id ?? `session:${session.id}`);
  const threadCreatedAt = runs[0]?.createdAt ?? session.createdAt;
  const turns = conversationTurns(conversation.messages, { id: session.id, status: conversation.session.status });
  const result = [];
  let createdAt = session.createdAt;
  for (const { turn, status, queuedId } of turns) {
    const [user] = turn;
    const run = await match(user, queuedId);
    if (run) {
      createdAt = run.createdAt;
      continue;
    }
    const message = directMessage(turn, status, limit);
    if (!message) continue;
    const startsSession: boolean = !runs.length && !result.length;
    if (user.createdAt != null) createdAt = new Date(user.createdAt).toISOString();
    result.push({
      id: startsSession ? threadId : JSON.stringify([session.id, user.id]),
      threadId,
      threadCreatedAt,
      ...message,
      posts: withPosts
        ? await readPosts(ctx, agentId, session.id, user.sender?.requestId ?? user.harnessRequestId)
        : undefined,
      createdAt,
      actions: [],
      startsSession,
      canReply: false,
      canOpen: true,
      needsResolution: false,
    });
  }
  return result;
}

// Longer than any reply worth reading in a thread. Sessions still has the original.
const messageLimit = 1024 * 1024;

async function linkedReply(ctx: CommandContext, agent: Agent, id: string, part: "opening" | "answer") {
  const sessionId = id.startsWith("session:") ? id.slice("session:".length) : linkedTurnId.parse(JSON.parse(id))[0];
  const page = await ctx.sessions.query({
    anchor: agentRef(ctx, agent),
    ids: [sessionId],
    includeArchived: true,
    limit: 1,
  });
  const session = page.items.find((item) => item.id === sessionId);
  const options = { timeout: 15_000, limit: messageLimit, withPosts: false };
  const turns = session && (await linkedTurns(ctx, agent.id, session, options));
  return turns?.find((turn) => turn.id === id)?.[part];
}

export const activityMessage = defineCommand({
  id: "ui.activity.message",
  title: "Read a full Supervisor message",
  params: {
    agentId: params.text({ required: true }),
    id: params.text({ required: true }),
    part: params.text({ required: true }),
  },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const part = z.enum(["opening", "answer"]).parse(input.part);
    let message: { text: string } | null | undefined;
    if (runId.safeParse(input.id).success) {
      const run = (await loadRun(ctx.storage, input.id))?.run;
      if (run?.agentId === agent.id && run.projectId === ctx.projectId && run.triggerKind !== "learning")
        message = await readFullReply(ctx, run, part, messageLimit);
    } else message = await linkedReply(ctx, agent, input.id, part);
    if (message === undefined) throw new Error("The full message is unavailable.");
    return { text: message?.text ?? null };
  },
});

export const activitySessions = defineCommand({
  id: "ui.activity.sessions",
  title: "Read linked Supervisor conversations",
  params: {
    agentId: params.text({ required: true }),
    cursor: params.text(),
    ids: params.json(),
    threadId: params.text(),
  },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    let ids = z.array(z.string()).min(1).max(12).optional().parse(input.ids);
    if (input.threadId) {
      const root = (await loadRun(ctx.storage, input.threadId))?.run;
      if (!root || root.agentId !== agent.id || root.projectId !== ctx.projectId || root.threadId)
        throw new Error("This conversation is unavailable.");
      const sessionId = root.sessionId ?? (await readTurnReceipt(ctx, root)).receipt?.sessionId;
      if (!sessionId) throw new Error("This conversation is unavailable.");
      if (ids && !ids.includes(sessionId)) return { items: [], nextCursor: null, threadId: input.threadId };
      ids = [sessionId];
    }
    const page = await ctx.sessions.query({
      anchor: agentRef(ctx, agent),
      ids,
      includeArchived: true,
      orderBy: "lastActivity",
      limit: ids?.length ?? 6,
      cursor: input.cursor,
    });
    const items = await Promise.all(
      page.items.map(async (session) => {
        const [turns, actions] = await Promise.all([
          linkedTurns(ctx, agent.id, session),
          readSessionActions(ctx, session.id),
        ]);
        return {
          id: session.id,
          sessionId: session.id,
          turns: turns ?? [],
          actions,
          unavailable: !turns,
          target: activitySessionTarget(ctx, session),
        };
      }),
    );
    return { items, nextCursor: page.nextCursor, threadId: input.threadId };
  },
});
