import { createHash, randomBytes } from "node:crypto";
import type { InvocationAuthority, InvocationSubject } from "pstdio-api-contracts/extension-kernel";

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

interface TaskLease {
  authority: InvocationAuthority;
  expiresAt: number;
  active(): boolean;
  suspended?(): boolean;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
}

/** Ephemeral credentials die with their host/request. Only host execution code can issue them. */
export const createInvocationAuthority = (deviceId: string, now = Date.now) => {
  const credentials = new Map<string, TaskLease>();
  const anonymous = (projectId: string): InvocationAuthority => ({ version: 1, projectId, deviceId, subject: null });
  const revoke = (key: string) => {
    const lease = credentials.get(key);
    if (!lease) return;
    credentials.delete(key);
    clearTimeout(lease.timer);
    lease.controller.abort();
  };
  const prune = () => {
    for (const [key, lease] of credentials) {
      if (lease.expiresAt <= now() || !lease.active()) revoke(key);
    }
  };
  const resolve = (token: string, projectId: string) => {
    prune();
    const lease = credentials.get(digest(token));
    if (!lease || lease.authority.projectId !== projectId || lease.suspended?.()) return null;
    return { authority: structuredClone(lease.authority), signal: lease.controller.signal };
  };
  return {
    anonymous,
    human: (projectId: string): InvocationAuthority => ({
      ...anonymous(projectId),
      subject: { kind: "human", principalId: `local-owner:${deviceId}` },
    }),
    automation: (projectId: string, runId: string, commandRef: string): InvocationAuthority => ({
      ...anonymous(projectId),
      subject: { kind: "automation", runId, commandRef, deviceId },
    }),
    issue(
      projectId: string,
      subject: Extract<InvocationSubject, { kind: "session-request" }>,
      active: () => boolean,
      suspended?: () => boolean,
    ) {
      prune();
      const token = randomBytes(32).toString("base64url");
      const key = digest(token);
      const timer = setTimeout(() => revoke(key), MAX_AGE_MS);
      timer.unref();
      const lease = {
        authority: { ...anonymous(projectId), subject: { ...subject } },
        expiresAt: now() + MAX_AGE_MS,
        active,
        suspended,
        controller: new AbortController(),
        timer,
      };
      credentials.set(key, lease);
      return {
        token,
        revoke: () => revoke(key),
        interruptCalls: () => {
          lease.controller.abort();
          lease.controller = new AbortController();
        },
      };
    },
    resolve,
    verify: async (token: string, projectId: string) => resolve(token, projectId)?.authority ?? null,
  };
};
