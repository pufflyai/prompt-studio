import { defineCommand, type JsonObject, params } from "@pstdio/sdk/extensions";
import { addRadar, readRadar, reviseRadar } from "../radar-records";
import { requireRunning } from "../run-lifecycle";
import { ideaStatus, isNewPost, saveIdea, updateIdea } from "../schemas";
import { changed, requireThread } from "../store";

const requireIdea = async (ctx: Parameters<typeof readRadar>[0], id: string) => {
  const idea = await readRadar(ctx, "ideas", id);
  if (!idea) throw new Error("Reply idea not found.");
  return idea;
};

const persistIdea = async (ctx: Parameters<typeof readRadar>[0], data: ReturnType<typeof saveIdea.parse>) => {
  const thread = await requireThread(ctx, data.threadId);
  if (isNewPost(thread)) throw new Error("A new post has no reply ideas; revise its draft instead.");
  if (data.replyTo && !thread.snapshot?.comments.some((comment) => comment.id === data.replyTo))
    throw new Error("replyTo must name a comment in the thread's snapshot.");
  const id = crypto.randomUUID();
  await addRadar(ctx, "ideas", { ...data, id, status: "new", createdAt: new Date().toISOString() });
  await changed(ctx, thread.id);
  return { id };
};

export const saveIdeaCommand = defineCommand({
  id: "save-idea",
  title: "Save a reply idea",
  cli: true,
  params: { input: params.json<JsonObject, { required: true }>({ required: true }) },
  async run(ctx, { input }) {
    const data = saveIdea.parse(input);
    await requireRunning(ctx, data.runId);
    return persistIdea(ctx, data);
  },
});
export const saveCurrentIdea = defineCommand({
  id: "save-current-idea",
  title: saveIdeaCommand.title,
  mutating: true,
  params: {
    resource: params.resource({ resourceType: "thread", required: true, resolvedFrom: "resource" }),
    body: params.longText({ required: true }),
    replyTo: params.text(),
  },
  async run(ctx, input) {
    const thread = await requireThread(ctx, input.resource.id);
    return persistIdea(
      ctx,
      saveIdea.parse({
        runId: thread.runId,
        threadId: thread.id,
        body: input.body,
        ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      }),
    );
  },
});

export const updateIdeaCommand = defineCommand({
  id: "update-idea",
  title: "Revise a reply idea",
  cli: true,
  params: { id: params.text({ required: true }), input: params.json({ required: true }) },
  async run(ctx, { id, input }) {
    const patch = updateIdea.parse(input);
    const idea = await requireIdea(ctx, id);
    await reviseRadar(ctx, "ideas", idea, { ...idea, ...patch });
    await changed(ctx, idea.threadId);
    return { id };
  },
});

export const setIdeaStatus = defineCommand({
  id: "set-idea-status",
  title: "Update reply idea status",
  cli: true,
  params: { id: params.text({ required: true }), status: params.text({ required: true }) },
  async run(ctx, { id, status }) {
    const value = ideaStatus.parse(status);
    const idea = await requireIdea(ctx, id);
    await reviseRadar(ctx, "ideas", idea, { ...idea, status: value });
    await changed(ctx, idea.threadId);
    return { id };
  },
});
