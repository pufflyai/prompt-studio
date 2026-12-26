import { defineCommand, type ExtensionContextBase, l10n, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { requireEnabledAgent } from "./agent-state";
import { ownedAgent } from "./commands";
import { imageType } from "./image-type";
import { scheduledWakeIndex } from "./indexes";
import { type Agent, profileGeneration } from "./profiles";
import { routineIndex } from "./routine-indexes";
import { cancelUpcoming } from "./routines";
import { taskFiles } from "./run-schema";
import { loadRun } from "./runs";
import { readScheduledWake, scheduledWakeCommandId } from "./scheduled-wake-store";
import { readMarkdown } from "./storage";

const agentId = params.text({ required: true, label: "Supervisor" });

async function upcomingRoutines(ctx: ExtensionContextBase, agent: Agent, now: string) {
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
          { field: "nextDueAt", op: "gte", value: now },
        ],
      },
    })
    .catch(() => null);
  return (page?.records ?? []).map(({ fields }) => ({
    kind: "routine" as const,
    id: String(fields.id),
    title: String(fields.name),
    dueAt: String(fields.nextDueAt),
  }));
}

async function upcomingWakes(ctx: ExtensionContextBase, agent: Agent) {
  // The host knows which jobs are still queued, including overdue and rescheduled attempts.
  const jobs = await ctx.automation.list({ commandId: scheduledWakeCommandId, status: ["queued"] });
  // The host lists by creation time. Match in due order, in batches small enough for an index query.
  const queue = jobs
    .flatMap((job) => (job.notBefore ? [{ jobId: job.id, dueAt: job.notBefore }] : []))
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const upcoming: { id: string; jobId: string; dueAt: string }[] = [];
  for (let start = 0; start < queue.length && upcoming.length < 3; start += 100) {
    const batch = queue.slice(start, start + 100);
    const page = await ctx.storage.records.query({
      index: scheduledWakeIndex.name,
      fields: ["id", "jobId"],
      limit: batch.length,
      where: {
        all: [
          { field: "agentId", op: "eq", value: agent.id },
          { field: "deviceId", op: "eq", value: agent.deviceId },
          { field: "profileGeneration", op: "eq", value: profileGeneration(agent) },
          { field: "cancelled", op: "missing" },
          { field: "jobId", op: "in", value: batch.map((job) => job.jobId) },
        ],
      },
    });
    const ids = new Map(page.records.map(({ fields }) => [String(fields.jobId), String(fields.id)]));
    for (const job of batch) {
      const id = ids.get(job.jobId);
      if (id) upcoming.push({ id, ...job });
      if (upcoming.length === 3) break;
    }
  }
  const rows = await Promise.all(
    upcoming.map(async ({ id, jobId, dueAt }) => {
      const { wake, record } = await readScheduledWake(ctx.storage, id);
      if (wake?.job?.id !== jobId || wake.cancelled || wake.reservation?.attempt !== wake.job.attempt) return [];
      const prompt = await readMarkdown(ctx.storage, record.asset).catch(() => "");
      const line = prompt.trim().split("\n", 1)[0]?.trim() || wake.key;
      const title = line.length > 96 ? `${line.slice(0, 95)}…` : line;
      return [{ kind: "wake" as const, id, title, dueAt }];
    }),
  );
  return rows.flat();
}

export async function upcomingActions(ctx: ExtensionContextBase, agent: Agent) {
  const now = new Date().toISOString();
  const [routines, wakes] = await Promise.all([
    upcomingRoutines(ctx, agent, now),
    upcomingWakes(ctx, agent).catch(() => []),
  ]);
  return [...routines, ...wakes].sort((a, b) => a.dueAt.localeCompare(b.dueAt));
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
