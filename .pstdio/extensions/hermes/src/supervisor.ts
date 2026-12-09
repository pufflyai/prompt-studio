import {
  commandRef,
  defineCommand,
  defineHook,
  defineResourceKind,
  type ExtensionContextBase,
  eventRef,
  params,
  type ResourceRef,
  type ResourceResolution,
} from "@pstdio/sdk/extensions";
import { complete, listModels, setupMessage } from "./gateway";
import { plannerId, plannerMessageForTurn, preparePlannerTurn } from "./planner-context";
import { changed, type Message, projectActivity, type Thread } from "./shared";

const threadIndex = "threads";
const threadResource = (ctx: ExtensionContextBase, id: string): ResourceRef => ({
  projectId: ctx.projectId,
  extensionId: ctx.extensionId,
  type: "supervisor-thread",
  id,
});

const resolveThreads = defineCommand({
  id: "resolve-threads",
  title: "Resolve Supervisor threads",
  params: { resources: params.json<ResourceRef[]>() },
  run(ctx, { resources }) {
    return (resources ?? []).flatMap<ResourceResolution>((resource) =>
      resource.type === "supervisor-thread"
        ? [
            {
              resource: threadResource(ctx, resource.id),
              target: { kind: "page", page: { kind: "page", id: "supervisor" } },
            },
          ]
        : [],
    );
  },
});

export const threadKind = defineResourceKind({
  id: "supervisor-thread",
  label: "Supervisor thread",
  icon: "message-square",
  resolveMany: resolveThreads.ref,
  activity: { comments: true, changes: true },
});

const answer = defineCommand({
  id: "answer",
  title: "Reply with Hermes",
  automation: true,
  params: { threadId: params.text({ required: true }), entryId: params.text({ required: true }) },
  async run(ctx, { threadId, entryId }) {
    const resource = threadResource(ctx, threadId);
    const user = await ctx.activity.get(resource, entryId);
    const { items } = await ctx.activity.query({ resource, limit: 32 });
    if (items.some((entry) => entry.replyToId === user.id)) return;
    let body: string;
    try {
      body = await complete(ctx.connections, {
        sessionId: threadId,
        key: user.id,
        message: await plannerMessageForTurn(ctx, entryId, user.body),
        signal: ctx.signal,
      });
    } catch (error) {
      if (ctx.signal?.aborted) throw error;
      body = `Hermes could not reply. ${setupMessage} Check your gateway, then send another message.`;
      ctx.logger.warn("Hermes Supervisor turn failed", { error: String(error) });
    }
    await ctx.activity.publish(resource, { key: `reply:${user.id}`, kind: "comment", replyToId: user.id, body });
    await ctx.events.emit(changed, {});
  },
});

export const supervisorCommands = {
  resolveThreads,
  answer,
  status: defineCommand({
    id: "status",
    title: "Check the Hermes gateway",
    cli: true,
    async run(ctx) {
      const models = await listModels(ctx.connections).catch(() => []);
      return { connected: models.length > 0 };
    },
  }),
  threads: defineCommand({
    id: "threads",
    title: "List Supervisor threads",
    cli: true,
    params: { cursor: params.text() },
    async run(ctx, { cursor }) {
      const result = await ctx.activity.query({ resource: threadResource(ctx, threadIndex), cursor, limit: 50 });
      const threads: Thread[] = result.items.map(({ id, body }) => ({ id, title: body }));
      return { threads, cursor: result.nextCursor };
    },
  }),
  messages: defineCommand({
    id: "messages",
    title: "Read a Supervisor thread",
    cli: true,
    params: { threadId: params.text({ required: true }), cursor: params.text() },
    async run(ctx, { threadId, cursor }) {
      if (threadId !== projectActivity) await ctx.activity.get(threadResource(ctx, threadIndex), threadId);
      const result = await ctx.activity.query({ resource: threadResource(ctx, threadId), cursor, limit: 50 });
      const messages = result.items.reverse().map<Message>((entry) => {
        const speaker = entry.replyToId ? "hermes" : "user";
        return {
          id: entry.id,
          role: entry.kind === "change" ? "activity" : speaker,
          text: entry.body,
          time: entry.createdAt,
          ...(entry.replyToId ? { replyToId: entry.replyToId } : {}),
        };
      });
      return { messages, cursor: result.nextCursor };
    },
  }),
  send: defineCommand({
    id: "send",
    title: "Message Hermes",
    cli: true,
    mutating: true,
    params: { threadId: params.text(), message: params.text({ required: true }) },
    async run(ctx, { threadId, message }) {
      const body = message.trim();
      if (!body || body.length > 6000) throw new Error("Enter a message between 1 and 6000 characters.");
      if (threadId === projectActivity) throw new Error("Start a chat thread to message Hermes.");
      const index = threadResource(ctx, threadIndex);
      const thread = threadId
        ? await ctx.activity.get(index, threadId)
        : await ctx.activity.publish(index, {
            key: `thread:${ctx.invocationId}`,
            kind: "comment",
            body: body.replace(/\s+/g, " ").slice(0, 68),
          });
      const entry = await ctx.activity.publish(threadResource(ctx, thread.id), {
        key: `message:${ctx.invocationId}`,
        kind: "comment",
        body,
      });
      let warning: string | undefined;
      try {
        await preparePlannerTurn(ctx, entry.id);
        await ctx.automation.enqueue({
          command: answer.ref,
          key: `reply:${entry.id}`,
          input: { params: { threadId: thread.id, entryId: entry.id } },
        });
      } catch (error) {
        warning = "Your message was saved, but Hermes could not start a reply. Use Retry reply to try again.";
        ctx.logger.warn("Hermes Supervisor could not queue a reply", { error: String(error) });
      }
      await ctx.events.emit(changed, {});
      return { thread: { id: thread.id, title: thread.body }, ...(warning ? { warning } : {}) };
    },
  }),
  retry: defineCommand({
    id: "retry",
    title: "Retry a Hermes reply",
    mutating: true,
    params: { threadId: params.text({ required: true }), entryId: params.text({ required: true }) },
    async run(ctx, { threadId, entryId }) {
      await ctx.activity.get(threadResource(ctx, threadIndex), threadId);
      const resource = threadResource(ctx, threadId);
      const entry = await ctx.activity.get(resource, entryId);
      if (entry.kind !== "comment" || entry.replyToId) throw new Error("Select a message sent to Hermes.");
      const history = await ctx.activity.query({ resource, limit: 50 });
      if (history.items.some((message) => message.replyToId === entryId)) return;
      await ctx.automation.enqueue({
        command: answer.ref,
        key: `retry:${entryId}:${ctx.invocationId}`,
        input: { params: { threadId, entryId } },
      });
      await ctx.events.emit(changed, {});
    },
  }),
  update: defineCommand({
    id: "post-update",
    title: "Post a Supervisor activity update",
    cli: true,
    mutating: true,
    params: { threadId: params.text(), message: params.text({ required: true }) },
    async run(ctx, { threadId, message }) {
      if (threadId && threadId !== projectActivity) await ctx.activity.get(threadResource(ctx, threadIndex), threadId);
      const entry = await ctx.activity.publish(threadResource(ctx, threadId || projectActivity), {
        key: `update:${ctx.invocationId}`,
        kind: "change",
        body: message.trim(),
      });
      await ctx.events.emit(changed, {});
      return { entryId: entry.id };
    },
  }),
};

const ticketChanged = eventRef<{ ticketId?: string; deleted?: boolean }>({
  extensionId: plannerId,
  id: "tickets.changed",
});
const getTicket = commandRef<{ id: string }, { title: string; shorthand: string; statusId: string } | null>({
  extensionId: plannerId,
  id: "get-ticket",
});
const workflowStatuses = commandRef<Record<string, never>, { selections?: { completedStatusIds: string[] } }>({
  extensionId: plannerId,
  id: "workflow-statuses.read",
});

export const onTicketChanged = defineHook({
  id: "ticket-completed",
  event: ticketChanged,
  async run(ctx, { ticketId, deleted }) {
    if (!ticketId || deleted) return;
    const resource = { projectId: ctx.projectId, extensionId: plannerId, type: "ticket", id: ticketId };
    const [ticket, workflow, activity] = await Promise.all([
      ctx.commands.execute(getTicket, { params: { id: ticketId } }),
      ctx.commands.execute(workflowStatuses, { params: {} }),
      ctx.activity.query({ resource, limit: 20 }),
    ]);
    if (!ticket.ok || !ticket.value) return;
    const ids = workflow.ok ? workflow.value.selections?.completedStatusIds : undefined;
    const completed = new Set(ids?.length ? ids : ["done"]);
    if (!completed.has(ticket.value.statusId)) return;
    const latest = activity.items.find(
      (entry) => entry.kind === "change" && entry.changes?.some((field) => field.field === "statusId"),
    );
    const change = latest?.changes?.find((field) => field.field === "statusId");
    if (!latest || !change) return;
    if (change.after !== ticket.value.statusId || completed.has(String(change.before))) return;
    await ctx.activity.publish(threadResource(ctx, projectActivity), {
      key: `ticket-completed:${latest.id}`,
      kind: "change",
      body: `${ticket.value.shorthand} · ${ticket.value.title} moved to ${change.afterLabel ?? "Done"}. Recorded by Planner at ${latest.createdAt}.`,
    });
    await ctx.events.emit(changed, {});
  },
});
