import type { HarnessSession, HarnessStartInput } from "pst-api-contracts";
import type { SessionsRouteDeps } from "../sessions/deps";
import type { ActiveSession } from "../sessions/session-store";
import { submittedRequestId } from "../sessions/submitted-message-identity";

type Deps = Pick<SessionsRouteDeps, "sessionService"> &
  Partial<Pick<SessionsRouteDeps, "invocationAuthority" | "sessionQueueEntriesService">>;

/** Only durable, host-claimed queue entries can become a delegated task identity. */
export const withSessionInvocation = async (
  input: { sessionId: string; projectId?: string; submittedQueuePosition?: number; signal?: AbortSignal },
  deps: Deps,
  entry: ActiveSession,
  start: (invocationToken?: string, bindCli?: HarnessStartInput["bindCli"]) => Promise<HarnessSession>,
) => {
  const authority = deps.invocationAuthority;
  const position = input.submittedQueuePosition;
  if (!authority || !input.projectId || position === undefined) return start();
  const queued = await deps.sessionQueueEntriesService?.get(position);
  const session = await deps.sessionService.get(input.sessionId);
  if (!queued?.dispatch_started_at || queued.session_id !== input.sessionId || session?.project_id !== input.projectId)
    throw new Error("Invocation request does not belong to this session and project.");
  input.signal?.throwIfAborted();
  if (
    session.status === "cancelled" ||
    entry.cancellationRequested ||
    deps.sessionService.store.get(input.sessionId) !== entry
  )
    throw new DOMException("Session was cancelled or replaced.", "AbortError");
  const requestId = submittedRequestId(input.sessionId, position);
  entry.invocationRequestId = requestId;
  const lease = authority.issue(
    input.projectId,
    {
      kind: "session-request",
      sessionId: input.sessionId,
      requestId,
      deviceId: authority.anonymous(input.projectId).deviceId,
    },
    () =>
      deps.sessionService.store.get(input.sessionId) === entry &&
      !entry.cancellationRequested &&
      entry.invocationRequestId === requestId &&
      !input.signal?.aborted,
    () => entry.invocationSteeringCount > 0,
  );
  entry.invocationLease = lease;
  input.signal?.addEventListener("abort", lease.revoke, { once: true });
  const revoke = () => {
    input.signal?.removeEventListener("abort", lease.revoke);
    if (entry.invocationLease === lease) entry.invocationLease = undefined;
    lease.revoke();
  };
  // Remote argument callbacks expire when a worker returns. Keep verification on
  // its live session handle. A shell launched during startup can arrive first.
  const verifier = Promise.withResolvers<HarnessSession["ownsCliShell"]>();
  const register = lease.bindCli;
  const bindCli =
    register &&
    ((pid: number) =>
      register(pid, async (pids) => {
        const check = await verifier.promise;
        return check ? check(pids) : false;
      }));
  try {
    const running = await start(lease.token, bindCli);
    verifier.resolve(running.ownsCliShell?.bind(running));
    void running.done.then(revoke, revoke);
    return running;
  } catch (error) {
    verifier.resolve(undefined);
    revoke();
    throw error;
  }
};
