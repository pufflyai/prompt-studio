import {
  commandRef,
  defineCommand,
  defineHook,
  defineResourceKind,
  type ExtensionContextBase,
  eventRef,
  params,
  type ResourceActivityEntry,
  type ResourceRef,
  type ResourceResolution,
} from "@pstdio/sdk/extensions";
import { defaultModelId, listModels, setupMessage } from "./gateway";
import { plannerId, withoutPlannerContext, withPlannerContext } from "./planner-context";
import { changed, harnessId, type SessionReply } from "./shared";

const activityResource = (ctx: Pick<ExtensionContextBase, "projectId" | "extensionId">): ResourceRef => ({
  projectId: ctx.projectId,
  extensionId: ctx.extensionId,
  type: "supervisor-thread",
  id: "project-activity",
});

const resolveActivity = defineCommand({
  id: "resolve-threads",
  title: "Resolve Supervisor activity",
  params: { resources: params.json<ResourceRef[]>() },
  run(ctx, { resources }) {
    const activity = activityResource(ctx);
    return (resources ?? []).flatMap<ResourceResolution>((resource) =>
      resource.type === activity.type
        ? [
            {
              resource: { ...activity, id: resource.id },
              target: { kind: "page", page: { kind: "page", id: "supervisor" } },
            },
          ]
        : [],
    );
  },
});

export const activityKind = defineResourceKind({
  id: "supervisor-thread",
  label: "Project activity",
  icon: "message-square",
  resolveMany: resolveActivity.ref,
  activity: { comments: true, changes: true },
});

function messageBody(message: string) {
  const body = message.trim();
  if (!body || body.length > 6000) throw new Error("Enter a message between 1 and 6000 characters.");
  return body;
}

const commentResource = (ctx: Pick<ExtensionContextBase, "projectId" | "extensionId">, id: string): ResourceRef => ({
  ...activityResource(ctx),
  id,
});

type SessionContext = Pick<ExtensionContextBase, "projectId" | "extensionId" | "sessions">;

async function sessionForComment(ctx: SessionContext, entry: ResourceActivityEntry) {
  if (entry.target?.harnessId !== harnessId) return undefined;
  if (entry.sessionId) return entry.sessionId;
  const { items } = await ctx.sessions.query({
    anchor: commentResource(ctx, entry.id),
    agent: harnessId,
    includeArchived: true,
    limit: 1,
  });
  return items[0]?.id;
}

const starting = new Map<string, Promise<string>>();
async function startSession(ctx: ExtensionContextBase, entry: ResourceActivityEntry) {
  if (entry.target?.harnessId !== harnessId || entry.replyToId) throw new Error("Choose a comment sent to Hermes.");
  const key = `${ctx.projectId}:${entry.id}`;
  const running = starting.get(key);
  if (running) return running;
  const launch = (async () => {
    const existing = await sessionForComment(ctx, entry);
    if (existing) return existing;
    if ((await ctx.workspaces.getCapacity()).deviceId !== entry.handoffDeviceId)
      throw new Error("Start this comment on the device where it was posted.");
    const session = await ctx.sessions.create({
      title: entry.body.replace(/\s+/g, " ").slice(0, 100),
      prompt: await withPlannerContext(ctx, entry.body),
      harness: { harnessId, model: entry.target?.modelId },
      anchors: [{ ...commentResource(ctx, entry.id), role: "primary" }],
      source: { type: "user" },
    });
    return session.id;
  })();
  starting.set(key, launch);
  try {
    return await launch;
  } finally {
    starting.delete(key);
    await ctx.events.emit(changed, {});
  }
}

async function projectActivity(ctx: ExtensionContextBase, cursor?: string) {
  const page = await ctx.activity.query({ resource: activityResource(ctx), cursor, limit: 30 });
  const comments = page.items.filter((entry) => entry.target?.harnessId === harnessId && !entry.sessionId);
  if (!comments.length) return page;
  const { items } = await ctx.resources.queryAnchorsMany({
    resources: comments.map(({ id }) => commentResource(ctx, id)),
    direction: "incoming",
    role: "primary",
    limit: 100,
  });
  const sessions = new Map(
    items
      .filter(({ source }) => source.type === "session" && source.extensionId === "pstdio")
      .map(({ source, target }) => [target.id, source.id]),
  );
  return {
    ...page,
    items: page.items.map((entry) => {
      const sessionId = sessions.get(entry.id);
      return sessionId ? { ...entry, sessionId, handoffError: undefined } : entry;
    }),
  };
}

export const supervisorCommands = {
  resolveActivity,
  status: defineCommand({
    id: "status",
    title: "Check the Hermes gateway",
    cli: true,
    async run(ctx) {
      const models = await listModels(ctx.connections).catch(() => []);
      return { connected: models.length > 0 };
    },
  }),
  activity: defineCommand({
    id: "activity",
    title: "Read project activity",
    cli: true,
    params: { cursor: params.text() },
    run(ctx, { cursor }) {
      return projectActivity(ctx, cursor);
    },
  }),
  send: defineCommand({
    id: "send",
    title: "Message Hermes",
    cli: true,
    mutating: true,
    params: { message: params.text({ required: true }) },
    async run(ctx, { message }) {
      const body = messageBody(message);
      if (!(await listModels(ctx.connections)).length) throw new Error(setupMessage);
      const resource = activityResource(ctx);
      const entry = await ctx.activity.publish(resource, {
        key: `message:${ctx.invocationId}`,
        kind: "comment",
        body,
        target: { harnessId, modelId: defaultModelId },
      });
      try {
        return { entryId: entry.id, sessionId: await startSession(ctx, entry) };
      } catch (error) {
        ctx.logger.warn("Hermes Supervisor could not start a session", { error: String(error) });
        return { entryId: entry.id };
      }
    },
  }),
  retry: defineCommand({
    id: "retry",
    title: "Retry starting Hermes",
    mutating: true,
    params: { entryId: params.text({ required: true }) },
    async run(ctx, { entryId }) {
      const entry = await ctx.activity.get(activityResource(ctx), entryId);
      return { sessionId: await startSession(ctx, entry) };
    },
  }),
  conversation: defineCommand({
    id: "conversation",
    title: "Read the Hermes session conversation",
    params: { entryId: params.text({ required: true }) },
    async run(ctx, { entryId }) {
      const entry = await ctx.activity.get(activityResource(ctx), entryId);
      const sessionId = await sessionForComment(ctx, entry);
      if (!sessionId) throw new Error("This comment has no Hermes session.");
      const { session, messages } = await ctx.sessions.getConversation(sessionId);
      // The first user turn is already shown as the root Activity comment.
      const firstUser = messages.findIndex(({ role }) => role === "user");
      const replies = messages.flatMap<SessionReply>(({ id, role, parts, sender, createdAt }, index) => {
        if (index === firstUser || (role !== "user" && role !== "assistant")) return [];
        const text = withoutPlannerContext(
          parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n"),
        );
        return text ? [{ id, role, text, author: sender?.name, createdAt }] : [];
      });
      return { replies, status: session.status };
    },
  }),
  reply: defineCommand({
    id: "reply",
    title: "Reply in the Hermes session",
    mutating: true,
    params: { entryId: params.text({ required: true }), message: params.text({ required: true }) },
    async run(ctx, { entryId, message }) {
      const body = messageBody(message);
      const entry = await ctx.activity.get(activityResource(ctx), entryId);
      const sessionId = await sessionForComment(ctx, entry);
      if (!sessionId) throw new Error("This comment has no Hermes session.");
      await ctx.sessions.followup({
        sessionId,
        prompt: await withPlannerContext(ctx, body),
        harness: { harnessId, model: entry.target?.modelId },
      });
    },
  }),
  update: defineCommand({
    id: "post-update",
    title: "Post a Supervisor activity update",
    cli: true,
    mutating: true,
    params: { message: params.text({ required: true }) },
    async run(ctx, { message }) {
      const entry = await ctx.activity.publish(activityResource(ctx), {
        key: `update:${ctx.invocationId}`,
        kind: "change",
        body: messageBody(message),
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
const getTicket = commandRef<{ id: string }, { title: string; shorthand: string } | null>({
  extensionId: plannerId,
  id: "get-ticket",
});
const workflowStatuses = commandRef<Record<string, never>, { selections?: { completedStatusIds: string[] } }>({
  extensionId: plannerId,
  id: "workflow-statuses.read",
});

async function publishCompletion(ctx: ExtensionContextBase, entryId: string, body: string) {
  const snapshots = ctx.storage.collection<{ body: string }>("planner-completions");
  const added = await snapshots.createIfAbsent(entryId, { body });
  const snapshot = added ? { body } : await snapshots.get(entryId);
  if (!snapshot) throw new Error("The Planner completion snapshot is unavailable.");
  try {
    await ctx.activity.publish(activityResource(ctx), {
      key: `ticket-completed:${entryId}`,
      kind: "change",
      body: snapshot.body,
    });
    return true;
  } catch (error) {
    // Earlier development builds published the same completion key with the ticket's label at that time.
    if (!(error instanceof Error) || error.message !== "Activity key was reused with changed content.") throw error;
    return false;
  }
}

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
    let published = false;
    for (const entry of activity.items.reverse()) {
      if (entry.kind !== "change") continue;
      const change = entry.changes?.find((field) => field.field === "statusId");
      if (!change || !completed.has(String(change.after)) || completed.has(String(change.before))) continue;
      const body = `${ticket.value.shorthand} · ${ticket.value.title} moved to ${change.afterLabel ?? "Done"}. Recorded by Planner at ${entry.createdAt}.`;
      published = (await publishCompletion(ctx, entry.id, body)) || published;
    }
    if (published) await ctx.events.emit(changed, {});
  },
});
