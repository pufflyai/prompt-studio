import { createHash } from "node:crypto";
import type {
  SessionSubmissionInput,
  SessionSubmissionReceipt,
  SessionSubmissionsApi,
} from "pstdio-api-contracts/extension-kernel";
import { createReadBoundary } from "pstdio-extensions";
import { z } from "zod";
import { sessionLogger } from "../../lib/logger";
import { createSessionAccess, type SessionApiScope } from "../extensions/command-environment/session-access";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { createLocalSession } from "./create-local-session";
import { sendSessionFollowUp } from "./send-session-followup";
import { createSessionQueueDrain } from "./session-queue-drain";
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
        .object({ kind: z.literal("existing"), sessionId: z.string().min(1), expectedRun: runSchema.optional() })
        .strict(),
    ]),
    prompt: z.string().min(1).max(2_000_000),
    attachments: z
      .array(z.object({ file_id: z.string().min(1) }).strict())
      .max(100)
      .optional(),
  })
  .strict();
export const canonicalSubmission = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalSubmission);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonicalSubmission(v)]),
    );
  return value;
};
let admissions = Promise.resolve();
export const withAdmissionLock = async <T>(operation: () => Promise<T>) => {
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

export const resolveSubmissionIdentity = async (deps: ExtensionsRouteDeps, scope: SessionApiScope, key: string) => {
  const read = createReadBoundary(scope.signal);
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

export const createSessionSubmissionsApi = (
  deps: ExtensionsRouteDeps,
  scope: SessionApiScope,
  options?: {
    prepare: (
      identity: Awaited<ReturnType<typeof resolveSubmissionIdentity>>,
      input: SessionSubmissionInput,
    ) => Promise<{ sessionId: string; restriction: unknown }>;
  },
): SessionSubmissionsApi => {
  const read = createReadBoundary(scope.signal);
  const access = createSessionAccess(deps, scope);
  const identity = (key: string) => resolveSubmissionIdentity(deps, scope, key);
  const receipt = async (
    row: NonNullable<Awaited<ReturnType<ExtensionsRouteDeps["sessionQueueEntriesService"]["getSubmission"]>>>,
  ): Promise<SessionSubmissionReceipt> => {
    if (row.deleted_at) throw new Error("expired_submission_key");
    const session = await read(() => access.requireProjectSession(row.session_id));
    return {
      key: row.key,
      projectId: row.project_id,
      deviceId: row.device_id,
      sessionId: row.session_id,
      requestId: submittedRequestId(row.session_id, row.queue_position),
      status:
        row.status === "running" && session.status === "awaiting_input"
          ? "awaiting-input"
          : (row.status as SessionSubmissionReceipt["status"]),
      assistantMessageIds: row.assistant_message_ids,
      ...(row.exit_cause ? { exitCause: row.exit_cause } : {}),
    };
  };
  const reuse = (saved: Parameters<typeof receipt>[0], fingerprint: string) => {
    if (saved.deleted_at) throw new Error("expired_submission_key");
    if (saved.fingerprint !== fingerprint) throw new Error("idempotency_conflict");
    return receipt(saved);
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
        const input = inputSchema.parse(raw) as SessionSubmissionInput;
        const owner = await identity(input.key);
        const prepared = await options?.prepare(owner, input);
        const fingerprint = createHash("sha256")
          .update(JSON.stringify(canonicalSubmission(prepared ? { input, restriction: prepared.restriction } : input)))
          .digest("hex");
        const saved = await read(() => deps.sessionQueueEntriesService.getSubmission(owner));
        if (saved) return reuse(saved, fingerprint);
        const submission = { ...owner, fingerprint };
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
            {
              kind: "extension",
              signal: scope.signal,
              submission,
              reservedSessionId: prepared?.sessionId,
              workbenchOrigin: () => scope.workbenchOrigin,
            },
          );
        } else {
          const session = await read(() => access.requireProjectSession(target.sessionId));
          await sendSessionFollowUp(
            deps,
            session,
            { prompt: input.prompt, attachments: input.attachments, source: { type: "user" } },
            {
              signal: scope.signal,
              submission,
              expectedRun: target.expectedRun,
              workbenchOrigin: scope.workbenchOrigin,
            },
          );
        }
        const row = await deps.sessionQueueEntriesService.getSubmission(owner);
        if (!row) throw new Error("Session admission was not persisted.");
        // Admission belongs to the host after commit; lost caller acknowledgements cannot cancel it.
        void createSessionQueueDrain(deps)().catch((err) =>
          sessionLogger.error(
            { err, event: "session.submission.dispatch_failed" },
            "Session submission remains durable after dispatch failure",
          ),
        );
        return receipt(row);
      }),
  };
};
