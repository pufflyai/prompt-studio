import type { CommandContext, ExtensionContextBase, ExtensionStorageApi, ResourceRef } from "@pstdio/sdk/extensions";
import { sessionBrowser } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { agentWorkspaceProvider } from "./agent-workspace";
import { changed } from "./events";
import {
  agentRef,
  loadAgent,
  requireAgentWorkspaceHarness,
  requireDevice,
  requireExecutionWorkspace,
} from "./profiles";
import { normalizeMarkdown, requireSaved, runKey, StaleRevision, saveRecords } from "./storage";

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
  reason: z.string().optional(),
});
export type AgentRun = z.infer<typeof runSchema>;

async function hash(input: string) {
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

async function loadRun(storage: ExtensionStorageApi, id: string) {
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

async function checkRepeatedWake(run: AgentRun, promptHash: string, normalized: string) {
  const expected = run.promptHash.startsWith("sha256:") ? promptHash : await hash(normalized);
  if (run.promptHash !== expected) throw new Error("This wake key has already been used with a different task.");
  return runState(run);
}

async function ensureAvailable(ctx: ExtensionContextBase, activeRunId: string | null) {
  if (!activeRunId) return;
  const active = await readRun(ctx.storage, activeRunId);
  if (active.status === "uncertain") throw new Error("Review and resolve the uncertain run before waking again.");
  if (active.status === "submitting") throw new Error("This agent is starting a session.");
  if (active.status === "submitted" && active.sessionId) {
    const session = await ctx.sessions.get(active.sessionId);
    if (session && activeStatuses.has(session.status)) throw new Error("This agent already has an active session.");
  }
}

type AdmissionResult = { status: "submitted"; sessionId: string } | { status: "refused"; reason: string };

async function beginSubmission(storage: ExtensionStorageApi, id: string, workspaceId: string) {
  const saved = await loadRun(storage, id);
  if (!saved || saved.run.status !== "uncertain" || saved.run.submissionStarted !== false) {
    throw new Error("The wake receipt changed before submission.");
  }
  // Compare the whole receipt, since abandoning also changes its status.
  requireSaved(
    await storage.records.commitIfCurrent({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: saved.record.recordId,
          expectedRevision: saved.record.revision,
          set: { "/submissionStarted": true, "/workspaceId": workspaceId },
        },
      ],
    }),
  );
}

async function finishRun(ctx: ExtensionContextBase, id: string, result: AdmissionResult) {
  const saved = await loadRun(ctx.storage, id);
  if (!saved || saved.run.status !== "uncertain") throw new Error("The wake receipt changed during submission.");
  const updated = { ...saved.run, ...result };
  await saveRecords(ctx.storage, [
    {
      recordId: saved.record.recordId,
      expectedRevision: saved.record.revision,
      replace: updated,
    },
  ]);
  return updated;
}

async function unknownSubmission(ctx: ExtensionContextBase, receipt: AgentRun): Promise<AgentRun> {
  try {
    const saved = await loadRun(ctx.storage, receipt.id);
    if (saved) return saved.run;
  } catch {
    // The intent remains durable even when cancellation or a lost response prevents a reread.
  }
  const { submissionStarted: _unconfirmed, ...known } = receipt;
  return { ...known, status: "uncertain" };
}

async function resolveSubmissionError(ctx: CommandContext, receipt: AgentRun, attempted: boolean, error: unknown) {
  // The host gives this error name only for a refusal before session creation.
  if (error instanceof Error && (!attempted || error.name === "SessionCreateRefused")) {
    try {
      return await finishRun(ctx, receipt.id, { status: "refused", reason: error.message.slice(0, 512) });
    } catch {
      return unknownSubmission(ctx, receipt);
    }
  }
  return unknownSubmission(ctx, receipt);
}

async function prepareWorkspace(ctx: CommandContext, receipt: AgentRun) {
  return ctx.workspaces.create({
    providerId: agentWorkspaceProvider,
    shorthandBase: `AGENT-${receipt.id.slice(0, 24)}`,
    anchors: [{ ...runRef(ctx, receipt), role: "context" }],
    params: {
      agentId: receipt.agentId,
      identityRevision: receipt.identityRevision,
      memoryRevision: receipt.memoryRevision,
    },
  });
}

async function removeWakeWorkspace(ctx: CommandContext, receipt: AgentRun, id?: string) {
  try {
    const workspaceId =
      id ??
      (await ctx.workspaces.query({ anchors: [runRef(ctx, receipt)], limit: 2 })).items.find(
        (workspace) => workspace.providerId === agentWorkspaceProvider,
      )?.id;
    if (workspaceId) await ctx.workspaces.delete(workspaceId);
  } catch (error) {
    ctx.logger.warn("Could not remove the unsubmitted agent workspace.", { runId: receipt.id, error: String(error) });
  }
}

export async function wakeAgent(ctx: CommandContext, input: z.input<typeof wakeSchema>): Promise<AgentRun> {
  const request = wakeSchema.parse(input);
  const { prompt } = request;
  const normalized = normalizeMarkdown(prompt);
  if (!normalized.trim() || new TextEncoder().encode(prompt).byteLength > 64 * 1024) {
    throw new Error("Enter a task of at most 64 KiB.");
  }

  const { agent, record } = await loadAgent(ctx.storage, request.agentId);
  await requireDevice(ctx, agent);
  const [id, digest] = await Promise.all([hash(JSON.stringify([agent.id, request.key])), hash(prompt)]);
  const promptHash = `sha256:${digest}`;
  const existing = await loadRun(ctx.storage, id);
  if (existing) return checkRepeatedWake(existing.run, promptHash, normalized);
  await ensureAvailable(ctx, agent.activeRunId);

  requireAgentWorkspaceHarness(agent.harness.harnessId);
  await requireExecutionWorkspace(ctx, agent);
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
    identityRevision: agent.identityRevision,
    memoryRevision: agent.memoryRevision,
    status: "uncertain",
    sessionId: null,
    submissionStarted: false,
  };
  const flight = flightId(receipt.projectId, receipt.id);
  if (inFlight.has(flight)) throw new Error("This wake is already being submitted. Check the run before retrying.");
  inFlight.add(flight);
  try {
    await requireDevice(ctx, agent);
    ctx.signal.throwIfAborted();
    try {
      await saveRecords(ctx.storage, [
        { recordId: record.recordId, expectedRevision: record.revision, set: { "/activeRunId": id } },
        { recordId: ctx.storage.records.id(runKey(id)), replace: receipt },
      ]);
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
      const repeated = await loadRun(ctx.storage, id);
      if (repeated) return checkRepeatedWake(repeated.run, promptHash, normalized);
      throw error;
    }

    await changed(ctx, agent.id).catch(() => undefined);
    let attempted = false;
    let workspaceId: string | undefined;
    try {
      await requireDevice(ctx, agent);
      ctx.signal.throwIfAborted();
      const workspace = await prepareWorkspace(ctx, receipt);
      workspaceId = workspace.id;
      if (!workspace.rootPath || workspace.setupError) {
        throw new Error(workspace.setupError ?? "The agent workspace did not become ready.");
      }
      await beginSubmission(ctx.storage, id, workspaceId);
      ctx.signal.throwIfAborted();
      attempted = true;
      const session = await ctx.sessions.create({
        title: agent.name,
        prompt,
        harness: agent.harness,
        workspaceId,
        anchors: [
          { ...agentRef(ctx, agent), role: "primary" },
          { ...runRef(ctx, receipt), role: "context" },
        ],
      });
      return await finishRun(ctx, id, { status: "submitted", sessionId: session.id });
    } catch (error) {
      if (!attempted || (error instanceof Error && error.name === "SessionCreateRefused")) {
        await removeWakeWorkspace(ctx, receipt, workspaceId);
      }
      return await resolveSubmissionError(ctx, receipt, attempted, error);
    }
  } finally {
    inFlight.delete(flight);
  }
}

async function findRunSession(ctx: CommandContext, run: AgentRun) {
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
  return result;
}

export async function reconcileRun(ctx: CommandContext, id: string, decision: "adopt" | "abandon") {
  const saved = await loadRun(ctx.storage, id);
  if (!saved) throw new Error("Run not found.");
  const { run, record } = saved;
  const { agent, record: profile } = await loadAgent(ctx.storage, run.agentId);
  await requireDevice(ctx, agent);
  if (decision === "abandon" && (run.status === "abandoned" || run.status === "refused")) {
    await removeWakeWorkspace(ctx, run);
    return run;
  }
  if (runState(run).status !== "uncertain" || agent.activeRunId !== id) {
    throw new Error("Only the current uncertain run can be resolved.");
  }
  const result = await findRunSession(ctx, run);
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
  if (!result) await removeWakeWorkspace(ctx, run);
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
