import { defineCommand, type ExtensionContextBase, l10n, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { requireEnabledAgent } from "./agent-state";
import { ownedAgent } from "./commands";
import { imageType } from "./image-type";
import { routineIndex } from "./routine-indexes";
import { cancelUpcoming } from "./routines";
import { taskFiles } from "./run-schema";
import { loadRun } from "./runs";

const agentId = params.text({ required: true, label: "Supervisor" });

export async function upcomingRoutines(ctx: ExtensionContextBase, agent: { id: string; deviceId: string }) {
  const page = await ctx.storage.records
    .query({
      index: routineIndex.name,
      fields: ["id", "name", "nextDueAt"],
      limit: 3,
      where: {
        all: [
          { field: "agentId", op: "eq", value: agent.id },
          { field: "deviceId", op: "eq", value: agent.deviceId },
          { field: "enabled", op: "eq", value: true },
          { field: "nextDueAt", op: "gte", value: new Date().toISOString() },
        ],
      },
    })
    .catch(() => null);
  return (page?.records ?? []).map(({ fields }) => ({
    id: String(fields.id),
    title: String(fields.name),
    dueAt: String(fields.nextDueAt),
  }));
}

export const activityCancel = defineCommand({
  id: "ui.activity.cancel",
  title: l10n("agents.cancelRun", "Cancel this run"),
  params: { agentId, routineId: params.text({ required: true }), dueAt: params.text({ required: true }) },
  async run(ctx, input) {
    await ownedAgent(ctx, input.agentId);
    return cancelUpcoming(ctx, input.agentId, input.routineId, input.dueAt);
  },
});

export const activityImage = defineCommand({
  id: "ui.activity.image",
  title: "Preview a Supervisor image",
  params: { agentId, runId: params.text({ required: true }), fileId: params.text({ required: true }) },
  async run(ctx, { agentId, runId, fileId }) {
    const agent = await ownedAgent(ctx, agentId);
    const saved = await loadRun(ctx.storage, runId);
    const file = saved?.run.attachments?.find((item) => item.fileId === fileId);
    const type = file && imageType(file.name);
    if (!type || !saved || saved.run.projectId !== ctx.projectId || saved.run.agentId !== agent.id)
      throw new Error("Image unavailable for this conversation.");
    const bytes = await ctx.sessions.readAttachment(fileId);
    return `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
  },
});

export const activityAttach = defineCommand({
  id: "ui.activity.attach",
  title: l10n("agents.attach", "Attach file"),
  params: { agentId, uploadIds: params.json({ required: true }) },
  async run(ctx, { agentId, uploadIds }) {
    const ids = z.array(z.string().min(1)).min(1).max(100).parse(uploadIds);
    const files = ctx.storage.scope({ type: "supervisor-draft", id: agentId }).files;
    const saved: { fileId: string; name: string }[] = [];
    try {
      await requireEnabledAgent(ctx, agentId);
      const staged = new Map((await files.list()).map((file) => [file.id, file]));
      for (const id of ids) {
        const upload = staged.get(id);
        if (!upload) throw new Error("The selected file is no longer available.");
        const file = await ctx.sessions.uploadAttachment({
          name: upload.name,
          mimeType: upload.mimeType,
          data: await files.getBytes(id),
        });
        saved.push({ fileId: file.fileId, name: file.name });
      }
      return taskFiles.parse(saved);
    } catch (error) {
      // Only this batch is known to have never reached admission. Earlier retries may already be in use.
      for (const file of saved) await ctx.sessions.deleteAttachment(file.fileId).catch(() => undefined);
      throw error;
    }
  },
});
