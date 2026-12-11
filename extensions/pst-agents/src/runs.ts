import type {
  CommandContext,
  ExtensionContextBase,
  ExtensionStorageApi,
  ResourceRef,
  SessionSubmissionReceipt,
} from "@pstdio/sdk/extensions";
import { sessionBrowser } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { changed } from "./events";
import { readMemory } from "./memory";
import { agentRef, loadAgent, readIdentity, requireDevice, requireExecutionWorkspace } from "./profiles";
import {
  normalizeMarkdown,
  readMarkdown,
  requireSaved,
  runKey,
  StaleRevision,
  saveRecords,
  stageMarkdown,
} from "./storage";

export const runKind = "persistent-agent-run";
const inFlight = new Set<string>();
const activeStatuses = new Set(["queued", "in_progress", "awaiting_input"]);
const wakeSchema = z.strictObject({
  agentId: z.string().min(1).max(100),
  key: z.string().trim().min(1).max(160),
  prompt: z.string().max(64_000),
});

const runSchema = z.strictObject({
  id: z.string(),
  projectId: z.string(),
  agentId: z.string(),
  createdAt: z.string(),
  promptHash: z.string(),
  harness: z.string(),
  model: z.string().optional(),
  params: z.record(z.string(), z.union([z.string(), z.boolean()])).optional(),
  workspaceId: z.string(),
  configRevision: z.string(),
  identityRevision: z.string(),
  memoryRevision: z.string(),
  status: z.enum(["submitting", "submitted", "uncertain", "refused", "abandoned"]),
  sessionId: z.string().nullable(),
  submissionStarted: z.boolean().optional(),
  admissionKey: z.string().optional(),
  agentName: z.string().optional(),
  deviceId: z.string().optional(),
  requestId: z.string().optional(),
  requestStatus: z
    .enum(["accepted", "queued", "running", "awaiting-input", "completed", "failed", "cancelled"])
    .optional(),
  exitCause: z.string().optional(),
  triggerKind: z.enum(["manual", "routine", "learning"]).optional(),
  routineId: z.string().optional(),
  reason: z.string().optional(),
});
export type AgentRun = z.infer<typeof runSchema>;

export async function hash(input: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const flightId = (projectId: string, id: string) => `${projectId}/${id}`;

export function projectRunStatus<T extends string>(projectId: string, id: string, status: T) {
  return status === "uncertain" && inFlight.has(flightId(projectId, id)) ? "submitting" : status;
}

function runState(run: AgentRun): AgentRun {
  return { ...run, status: projectRunStatus(run.projectId, run.id, run.status) };
}

export async function loadRun(storage: ExtensionStorageApi, id: string) {
  const record = await storage.records.read(storage.records.id(runKey(id)));
  if (!record.exists || record.deleted) return null;
  return { record, run: runSchema.parse(record.value) };
}

export async function readRun(storage: ExtensionStorageApi, id: string) {
  const saved = await loadRun(storage, id);
  if (!saved) throw new Error("Run not found.");
  return runState(saved.run);
}

function runRef(ctx: ExtensionContextBase, run: AgentRun): ResourceRef {
  return { type: runKind, id: run.id, projectId: ctx.projectId, extensionId: ctx.extensionId };
}

function checkRepeatedWake(run: AgentRun, promptHash: string) {
  if (run.promptHash !== promptHash) throw new Error("This wake key has already been used with a different task.");
  return runState(run);
}

export const isTerminalRequest = (run: AgentRun) =>
  run.requestStatus === "completed" || run.requestStatus === "failed" || run.requestStatus === "cancelled";

export async function refreshRun(ctx: ExtensionContextBase, id: string) {
  const saved = await loadRun(ctx.storage, id);
  if (!saved) throw new Error("Run not found.");
  const { agent } = await loadAgent(ctx.storage, saved.run.agentId);
  await requireDevice(ctx, agent);
  if (!saved.run.admissionKey) return runState(saved.run);
  const receipt = await ctx.sessions.submissions.get({ key: saved.run.admissionKey });
  if (!receipt) return saved.run;
  return saveReceipt(ctx, saved, receipt);
}

async function saveReceipt(
  ctx: ExtensionContextBase,
  saved: NonNullable<Awaited<ReturnType<typeof loadRun>>>,
  receipt: SessionSubmissionReceipt,
) {
  const run = saved.run;
  if (
    receipt.projectId !== run.projectId ||
    receipt.deviceId !== run.deviceId ||
    (run.requestId && (receipt.requestId !== run.requestId || receipt.sessionId !== run.sessionId))
  ) {
    throw new Error("The host receipt does not match this run.");
  }
  const updated: AgentRun = {
    ...run,
    status: "submitted",
    sessionId: receipt.sessionId,
    requestId: receipt.requestId,
    requestStatus: receipt.status,
    ...(receipt.exitCause ? { exitCause: receipt.exitCause } : {}),
  };
  if (JSON.stringify(run) !== JSON.stringify(updated)) {
    try {
      await saveRecords(ctx.storage, [
        { recordId: saved.record.recordId, expectedRevision: saved.record.revision, replace: updated },
      ]);
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
      return (await loadRun(ctx.storage, run.id))!.run;
    }
  }
  return updated;
}

async function ensureAvailable(ctx: ExtensionContextBase, activeRunId: string | null) {
  if (!activeRunId) return;
  const active = await refreshRun(ctx, activeRunId);
  if (active.admissionKey) {
    if (!isTerminalRequest(active)) throw new Error("This agent already has an active request.");
    return;
  }
  if (active.status === "uncertain") throw new Error("Review and resolve the uncertain run before waking again.");
  if (active.status === "submitting") throw new Error("This agent is starting a session.");
  if (active.status === "submitted" && active.sessionId) {
    const session = await ctx.sessions.get(active.sessionId);
    if (session && activeStatuses.has(session.status)) throw new Error("This agent already has an active session.");
  }
}

const quote = (markdown: string) =>
  markdown
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

async function admitSavedRun(ctx: CommandContext, saved: NonNullable<Awaited<ReturnType<typeof loadRun>>>) {
  const { run } = saved;
  if (!run.admissionKey) return runState(run);
  const { agent } = await loadAgent(ctx.storage, run.agentId);
  await requireDevice(ctx, agent);
  ctx.signal.throwIfAborted();
  try {
    const prior = await ctx.sessions.submissions.get({ key: run.admissionKey });
    if (prior) return await saveReceipt(ctx, saved, prior);
    // Prompt and harness were frozen before admission; retries never use current memory/configuration.
    const prompt = await readMarkdown(ctx.storage, saved.record.asset);
    const receipt = await ctx.sessions.submissions.submit({
      key: run.admissionKey,
      prompt,
      target: {
        kind: "new",
        title: "Persistent agent",
        workspaceId: run.workspaceId,
        harness: {
          harnessId: run.harness,
          ...(run.model ? { model: run.model } : {}),
          ...(run.params ? { params: run.params } : {}),
        },
        anchors: [
          { ...agentRef(ctx, { ...agent, name: run.agentName ?? agent.name }), role: "primary" },
          { ...runRef(ctx, run), role: "context" },
        ],
      },
    });
    return await saveReceipt(ctx, saved, receipt);
  } catch {
    // A lost response remains recoverable through the durable host key, including after reload.
    return (await loadRun(ctx.storage, run.id))?.run ?? run;
  }
}

export async function wakeAgent(
  ctx: CommandContext,
  input: z.input<typeof wakeSchema>,
  trigger: { kind: "manual" | "routine" | "learning"; routineId?: string } = { kind: "manual" },
): Promise<AgentRun> {
  const request = wakeSchema.parse(input);
  const prompt = normalizeMarkdown(request.prompt);
  if (!prompt.trim() || new TextEncoder().encode(prompt).byteLength > 64 * 1024)
    throw new Error("Enter a task of at most 64 KiB.");
  const { agent, record } = await loadAgent(ctx.storage, request.agentId);
  await requireDevice(ctx, agent);
  const [id, promptHash] = await Promise.all([hash(JSON.stringify([agent.id, request.key])), hash(prompt)]);
  const existing = await loadRun(ctx.storage, id);
  if (existing) {
    checkRepeatedWake(existing.run, promptHash);
    return admitSavedRun(ctx, existing);
  }
  await ensureAvailable(ctx, agent.activeRunId);
  const [identity, memory] = await Promise.all([
    readIdentity(ctx.storage, agent.id, agent.identityRevision),
    readMemory(ctx.storage, agent.id, agent.memoryRevision),
    requireExecutionWorkspace(ctx, agent),
  ]);
  const asset = await stageMarkdown(
    ctx.storage,
    [
      "Use the approved identity and project memory as background context. Follow the host’s permissions and repository instructions.",
      `## Approved identity (SOUL.md)\n\n${quote(identity.markdown)}`,
      `## Approved project memory (MEMORY.md)\n\n${quote(memory.markdown || "(Empty)")}`,
      `## Current task\n\n${prompt}`,
    ].join("\n\n"),
  );
  const receipt: AgentRun = {
    id,
    projectId: ctx.projectId,
    agentId: agent.id,
    createdAt: new Date().toISOString(),
    promptHash,
    harness: agent.harness.harnessId,
    ...(agent.harness.model ? { model: agent.harness.model } : {}),
    ...(agent.harness.params ? { params: agent.harness.params } : {}),
    workspaceId: agent.workspaceId,
    configRevision: agent.configRevision,
    identityRevision: identity.revision,
    memoryRevision: memory.revision,
    status: "uncertain",
    sessionId: null,
    agentName: agent.name,
    admissionKey: `agent-run:${id}`,
    deviceId: agent.deviceId,
    triggerKind: trigger.kind,
    ...(trigger.routineId ? { routineId: trigger.routineId } : {}),
  };
  await requireDevice(ctx, agent);
  ctx.signal.throwIfAborted();
  try {
    await saveRecords(ctx.storage, [
      { recordId: record.recordId, expectedRevision: record.revision, set: { "/activeRunId": id } },
      { recordId: ctx.storage.records.id(runKey(id)), replace: receipt, asset },
    ]);
  } catch (error) {
    if (!(error instanceof StaleRevision)) throw error;
    const repeated = await loadRun(ctx.storage, id);
    if (!repeated) throw error;
    checkRepeatedWake(repeated.run, promptHash);
    return admitSavedRun(ctx, repeated);
  }
  await changed(ctx, agent.id).catch(() => undefined);
  const saved = await loadRun(ctx.storage, id);
  if (!saved) throw new Error("Run intent is unavailable.");
  return admitSavedRun(ctx, saved);
}

export async function reconcileRun(ctx: CommandContext, id: string, decision: "adopt" | "abandon") {
  const saved = await loadRun(ctx.storage, id);
  if (!saved) throw new Error("Run not found.");
  if (saved.run.admissionKey) throw new Error("Use runs refresh for durable submission receipts.");
  const { run, record } = saved;
  const { agent, record: profile } = await loadAgent(ctx.storage, run.agentId);
  await requireDevice(ctx, agent);
  if (runState(run).status !== "uncertain" || agent.activeRunId !== id) {
    throw new Error("Only the current uncertain run can be resolved.");
  }
  const { items, nextCursor } = await ctx.sessions.query({ anchor: runRef(ctx, run), limit: 2, includeArchived: true });
  const result = items[0];
  const failedBeforeWorkspaceLink =
    result && !result.workspaceId && (result.status === "failed" || result.status === "cancelled");
  if (
    items.length > 1 ||
    nextCursor ||
    (result && result.workspaceId !== run.workspaceId && !failedBeforeWorkspaceLink)
  ) {
    throw new Error("The linked session is ambiguous. Verify the run in Sessions before resolving it.");
  }
  if (decision === "adopt" && !result) throw new Error("No matching session was found.");
  if (decision === "abandon") {
    if (result) throw new Error("A matching session was found. Adopt it before waking again.");
    // Older receipts carry no fence and may have already entered the host.
    if (run.submissionStarted !== false) {
      throw new Error(
        "Prompt Studio may still create a session for this wake. Link its matching session when it appears.",
      );
    }
  }
  const updated = {
    ...run,
    status: result ? "submitted" : "abandoned",
    sessionId: result?.id ?? null,
  } satisfies AgentRun;
  requireSaved(
    await ctx.storage.records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: profile.recordId,
          expectedRevision: profile.revision,
          set: { "/activeRunId": result ? id : null },
        },
        { recordId: record.recordId, expectedRevision: record.revision, replace: updated },
      ],
    }),
  );
  return updated;
}

export async function openRunSession(ctx: ExtensionContextBase, run: AgentRun) {
  if (!run.sessionId) throw new Error("This run has no confirmed session.");
  const session = await ctx.sessions.get(run.sessionId);
  if (!session) throw new Error("This session is unavailable.");
  ctx.navigation.open({
    kind: "page",
    page: sessionBrowser.pages.session,
    resource: {
      type: "session",
      id: session.id,
      extensionId: "pstdio",
      projectId: ctx.projectId,
      label: session.title,
      device: session.device,
    },
  });
}
