import type {
  HarnessEventSink,
  HarnessExit,
  HarnessParams,
  HarnessRestrictedTargetV1,
  HarnessSession,
  SessionMessage,
} from "pstdio-api-contracts";
import { assertRestrictedHarnessTarget } from "pstdio-api-runtime-host";
import {
  type RestrictionDeps,
  readRestriction,
  restrictedAdmissionSchema,
  restrictedNativeKey,
  restrictionRecords,
  saveRestriction,
} from "./restricted-session-policy";

export async function restrictSessionRun(
  deps: Partial<RestrictionDeps> & {
    accountService?: import("./deps").SessionsRouteDeps["accountService"];
    workspaceCapacityService?: import("./deps").SessionsRouteDeps["workspaceCapacityService"];
    sessionQueueEntriesService?: import("./deps").SessionsRouteDeps["sessionQueueEntriesService"];
  },
  input: {
    sessionId: string;
    projectId?: string;
    agentId: string;
    events: HarnessEventSink;
    signal?: AbortSignal;
    submittedQueuePosition?: number;
    model?: string | null;
    params?: HarnessParams;
  },
  capabilities: () => Promise<readonly string[]>,
  getRestrictedTarget?: () => Promise<HarnessRestrictedTargetV1 | null>,
) {
  const saved = await readRestriction(deps, input.projectId, input.sessionId);
  if (!saved) return null;
  const status = await deps.accountService?.status();
  const owner = status?.login ? JSON.stringify([status.login.managerOrigin, status.login.accountId]) : "local";
  if (
    !status ||
    status.signInRequired ||
    owner !== saved.admission.ownerId ||
    deps.workspaceCapacityService?.deviceId !== saved.admission.deviceId
  )
    throw new Error("restricted_session_owner_changed");
  const policy = saved.admission.restriction;
  if (!policy || saved.admission.cancelledAt) throw new Error("restricted_session_cancelled");
  if (saved.admission.harnessId !== input.agentId || saved.admission.projectId !== input.projectId)
    throw new Error("restricted_session_identity_mismatch");
  if (!(await capabilities()).includes("PromptOnlySessions")) throw new Error("restricted_execution_unavailable");
  if (getRestrictedTarget || policy.qualifiedTarget)
    assertRestrictedHarnessTarget(
      getRestrictedTarget ? await getRestrictedTarget() : null,
      policy.qualifiedTarget,
      input,
    );
  const receipt = await deps.sessionQueueEntriesService?.getSubmission({
    project_id: saved.admission.projectId,
    owner_id: saved.admission.ownerId,
    extension_id: saved.admission.extensionId,
    key: restrictedNativeKey(saved.admission.key),
  });
  if (
    !receipt ||
    receipt.session_id !== input.sessionId ||
    receipt.queue_position !== input.submittedQueuePosition ||
    !["queued", "running"].includes(receipt.status) ||
    saved.admission.completedAt
  )
    throw new Error("restricted_session_request_mismatch");
  const remaining = Date.parse(policy.deadline) - Date.now();
  if (remaining <= 0) throw new Error("restricted_session_expired");
  const abort = new AbortController();
  const signal = AbortSignal.any([abort.signal, ...(input.signal ? [input.signal] : [])]);
  let native: HarnessSession | undefined;
  let stopping: Promise<void> | undefined;
  let violated = false;
  let nativeExit: HarnessExit | undefined;
  let nativeFailed = false;
  let completing: Promise<void> | undefined;
  let completed = false;
  const done = Promise.withResolvers<HarnessExit>();
  const stop = () => {
    abort.abort(new Error("Restricted session stopped."));
    if (native)
      stopping ??= Promise.resolve()
        .then(() => native!.stop())
        .catch((error) => {
          stopping = undefined;
          throw error;
        });
    const stopped = stopping ?? Promise.resolve();
    void stopped.then(() => complete()).catch(() => {});
    return stopped;
  };
  const timer = setTimeout(() => {
    violated = true;
    void stop().catch(() => {});
  }, remaining);
  const events: HarnessEventSink = {
    getMessages: () => input.events.getMessages(),
    push: (patch) => {
      input.events.push(patch);
      let bytes = 0;
      for (const message of input.events.getMessages() as SessionMessage[]) {
        if (message.role !== "assistant") continue;
        for (const part of message.parts) {
          if (part.type === "tool") violated = true;
          if (part.type === "text") bytes += Buffer.byteLength(part.text);
        }
      }
      if (bytes > policy.maxOutputBytes) violated = true;
      if (violated) void stop().catch(() => {});
    },
  };
  const finish = async (completed: boolean) => {
    const records = await restrictionRecords(deps as RestrictionDeps, saved.admission.projectId);
    const row = await records.read(saved.record.recordId);
    const current = restrictedAdmissionSchema.parse(row.value);
    if (completed && !current.cancelledAt)
      await saveRestriction(records, row, { ...current, completedAt: new Date().toISOString() });
    else if (!current.cancelledAt)
      await saveRestriction(records, row, { ...current, cancelledAt: new Date().toISOString() });
  };
  // A cleanup failure must leave the neutral done promise pending: its owner
  // and handle stay retryable until a later stop acknowledges native cleanup.
  const complete = () => {
    if (!nativeExit || completing || completed) return;
    const exit = nativeExit;
    completing = Promise.resolve()
      .then(async () => {
        const cancelled = violated || signal.aborted || Date.now() > Date.parse(policy.deadline);
        if (cancelled || nativeFailed) await stop();
        await finish(!cancelled && !nativeFailed && exit.status === "completed");
        clearTimeout(timer);
        completed = true;
        done.resolve(cancelled ? { status: "cancelled" } : exit);
      })
      .catch(() => {
        completing = undefined;
      });
  };
  return {
    restriction: policy,
    signal,
    events,
    wrap: (session: HarnessSession): HarnessSession => {
      native = session;
      if (signal.aborted || violated) void stop().catch(() => {});
      void session.done.then(
        (exit) => {
          nativeExit = exit;
          complete();
        },
        () => {
          nativeFailed = true;
          nativeExit = { status: "failed" };
          complete();
        },
      );
      return { ...session, done: done.promise, stop };
    },
    reject: async () => {
      clearTimeout(timer);
      await stop();
      await finish(false);
    },
  };
}
