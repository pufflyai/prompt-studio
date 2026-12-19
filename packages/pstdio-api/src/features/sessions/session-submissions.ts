import { createHash } from "node:crypto";
import type {
  SessionSubmissionInput,
  SessionSubmissionReceipt,
  SessionSubmissionsApi,
} from "pstdio-api-contracts/extension-kernel";
import { SessionSubmissionPreconditionError } from "pstdio-db";
import { SessionSubmissionPreconditionError as SqliteSubmissionPreconditionError } from "pstdio-db/sqlite";
import { createReadBoundary } from "pstdio-extensions";
import { z } from "zod";
import { createSessionAccess, type SessionApiScope } from "../extensions/command-environment/session-access";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { createLocalSession, SessionCreateRefused } from "./create-local-session";
import { recoverDispatchSender } from "./recover-dispatch-sender";
import { sendSessionFollowUp } from "./send-session-followup";
import { scheduleAdmittedSessionDispatch } from "./session-queue-drain";
import { steerSubmission } from "./submission-steering";
import { submittedRequestId } from "./submitted-message-identity";

const runSchema = z
  .object({ status: z.string(), startedAt: z.string().nullable(), endedAt: z.string().nullable() })
  .strict();
const inputSchema = z
  .object({
    key: z.string().min(1).max(256),
    target: z.discriminatedUnion("kind", [
      z
        .object({
          kind: z.literal("new"),
          title: z.string().min(1).max(1024),
          workspaceId: z.string().min(1),
          harness: z
            .object({
              harnessId: z.string().min(1),
              model: z.string().optional(),
              params: z.record(z.string(), z.union([z.string(), z.boolean()])).optional(),
            })
            .strict(),
          // Preserve the fingerprint of an admitted prerelease request during recovery.
          instructions: z
            .string()
            .min(1)
            .max(64 * 1024)
            .optional(),
          anchors: z
            .array(
              z
                .object({
                  type: z.string(),
                  id: z.string(),
                  projectId: z.string().optional(),
                  extensionId: z.string().optional(),
                })
                .passthrough(),
            )
            .optional(),
        })
        .strict(),
      z
        .object({
          kind: z.literal("existing"),
          sessionId: z.string().min(1),
          expectedRun: runSchema.optional(),
          steer: z.boolean().optional(),
          steerIfRequestId: z.string().min(1).max(256).optional(),
        })
        .strict(),
    ]),
    prompt: z.string().min(1).max(2_000_000),
    precondition: z.strictObject({ recordId: z.string().min(1), revision: z.string().min(1) }).optional(),
    preconditions: z
      .array(z.strictObject({ recordId: z.string().min(1), revision: z.string().min(1) }))
      .min(1)
      .max(32)
      .optional(),
    attachments: z
      .array(z.object({ file_id: z.string().min(1) }).strict())
      .max(100)
      .optional(),
  })
  .strict();
const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)]),
    );
  return value;
};
let admissions = Promise.resolve();
const withAdmissionLock = async <T>(operation: () => Promise<T>) => {
  const previous = admissions;
  const gate = Promise.withResolvers<void>();
  admissions = previous.then(() => gate.promise);
  await previous;
  try {
    return await operation();
  } finally {
    gate.resolve();
  }
};

export const createSessionSubmissionsApi = (
  deps: ExtensionsRouteDeps,
  scope: SessionApiScope,
): SessionSubmissionsApi => {
  const read = createReadBoundary(scope.signal);
  const access = createSessionAccess(deps, scope);
  const identity = async (key: string) => {
    scope.signal?.throwIfAborted();
    if (!scope.extensionId) throw new Error("Session submissions require an extension identity.");
    if (!(await read(() => deps.projectService.get(scope.projectId)))) throw new Error("Project not found.");
    const status = await read(() => deps.accountService.status());
    if (status.signInRequired) throw new Error("Sign in before reading session submissions.");
    const login = status.login;
    return {
      project_id: scope.projectId,
      owner_id: login ? JSON.stringify([login.managerOrigin, login.accountId]) : "local",
      extension_id: scope.extensionId,
      key,
      device_id: deps.workspaceCapacityService.deviceId,
    };
  };
  const receipt = async (
    row: NonNullable<Awaited<ReturnType<ExtensionsRouteDeps["sessionQueueEntriesService"]["getSubmission"]>>>,
  ): Promise<SessionSubmissionReceipt> => {
    if (row.deleted_at) throw new Error("expired_submission_key");
    const session = await read(() => access.requireProjectSession(row.session_id));
    if (row.status.startsWith("finishing_saved_") && !deps.sessionService.store.get(session.id)) {
      const queue = deps.sessionQueueEntriesService;
      const entry = await read(() => queue.get(row.queue_position));
      if (entry?.session_id === session.id && entry.dispatch_started_at) {
        await read(() => recoverDispatchSender(deps, session, entry, "saved", { localOnly: true }));
        row = (await read(() => queue.getSubmission(row))) ?? row;
      }
    }
    const outputPending = row.status.startsWith("finishing_");
    const status = outputPending ? "running" : (row.status as SessionSubmissionReceipt["status"]);
    return {
      key: row.key,
      projectId: row.project_id,
      deviceId: row.device_id,
      sessionId: row.session_id,
      requestId: submittedRequestId(row.session_id, row.queue_position),
      status: !outputPending && status === "running" && session.status === "awaiting_input" ? "awaiting-input" : status,
      assistantMessageIds: outputPending ? [] : row.assistant_message_ids,
      ...(row.exit_cause && !outputPending ? { exitCause: row.exit_cause } : {}),
    };
  };
  const reuse = async (saved: Parameters<typeof receipt>[0], fingerprint: string) => {
    if (saved.deleted_at) throw new Error("expired_submission_key");
    if (saved.fingerprint !== fingerprint) throw new Error("idempotency_conflict");
    const recovered = await receipt(saved);
    if (recovered.status === "queued") scheduleAdmittedSessionDispatch(deps);
    return recovered;
  };
  /** Join the running request when asked and possible; otherwise queue a follow-up. */
  const admitExisting = async (
    target: Extract<SessionSubmissionInput["target"], { kind: "existing" }>,
    input: Pick<SessionSubmissionInput, "prompt" | "attachments">,
    submission: Parameters<typeof steerSubmission>[3],
  ) => {
    const session = await read(() => access.requireProjectSession(target.sessionId));
    const steered =
      (target.steer || target.steerIfRequestId) &&
      !target.expectedRun &&
      (await steerSubmission(deps, session, input, submission, scope.workbenchOrigin, target.steerIfRequestId));
    if (!steered)
      await sendSessionFollowUp(
        deps,
        session,
        { prompt: input.prompt, attachments: input.attachments, source: { type: "user" } },
        { signal: scope.signal, submission, expectedRun: target.expectedRun, workbenchOrigin: scope.workbenchOrigin },
      );
    scheduleAdmittedSessionDispatch(deps);
  };
  const get = async ({ key }: { key: string }) => {
    z.string().min(1).max(256).parse(key);
    const owner = await identity(key);
    const row = await read(() => deps.sessionQueueEntriesService.getSubmission(owner));
    return row ? receipt(row) : null;
  };
  return {
    get,
    submit: async (raw: SessionSubmissionInput) =>
      withAdmissionLock(async () => {
        const { precondition, preconditions, ...input } = inputSchema.parse(raw) as SessionSubmissionInput;
        const owner = await identity(input.key);
        const fingerprint = createHash("sha256")
          .update(JSON.stringify(canonical(input)))
          .digest("hex");
        const saved = await read(() => deps.sessionQueueEntriesService.getSubmission(owner));
        if (saved) return reuse(saved, fingerprint);
        if (input.target.kind === "new" && "instructions" in input.target && input.target.instructions !== undefined)
          throw new SessionCreateRefused(
            "Place AGENTS.md in an extension-owned workspace and submit its workspace ID.",
          );
        const submission = { ...owner, fingerprint, precondition, preconditions };
        const target = input.target;
        if (target.kind === "new") {
          const workspace = await read(() => access.requireProjectWorkspace(target.workspaceId));
          const project = await read(() => deps.projectService.get(scope.projectId));
          if (!project) throw new Error("Project not found.");
          const harness = target.harness;
          await createLocalSession(
            deps,
            { project, workspace },
            {
              title: target.title,
              prompt: input.prompt,
              agent: harness.harnessId,
              model: harness.model,
              params: harness.params,
              anchors: target.anchors,
              attachments: input.attachments,
              source: { type: "user" },
            },
            { kind: "extension", signal: scope.signal, submission, workbenchOrigin: () => scope.workbenchOrigin },
          );
        } else {
          await admitExisting(target, input, submission);
        }
        const row = await deps.sessionQueueEntriesService.getSubmission(owner);
        if (!row) throw new Error("Session admission was not persisted.");
        return receipt(row);
      }).catch((error: unknown) => {
        if (error instanceof SessionSubmissionPreconditionError || error instanceof SqliteSubmissionPreconditionError)
          throw new SessionCreateRefused(error);
        throw error;
      }),
  };
};
