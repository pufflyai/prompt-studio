import { createHash, randomBytes } from "node:crypto";
import type { InvocationAuthority, InvocationSubject } from "pstdio-api-contracts/extension-kernel";

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

/** Ephemeral credentials die with their host/request. Only host execution code can issue them. */
export const createInvocationAuthority = (deviceId: string, now = Date.now) => {
  const credentials = new Map<
    string,
    { authority: InvocationAuthority; expiresAt: number; active: () => boolean; suspended?: () => boolean }
  >();
  const anonymous = (projectId: string): InvocationAuthority => ({ version: 1, projectId, deviceId, subject: null });
  const prune = () => {
    for (const [key, lease] of credentials) {
      if (lease.expiresAt <= now() || !lease.active()) credentials.delete(key);
    }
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
      credentials.set(key, {
        authority: { ...anonymous(projectId), subject: { ...subject } },
        expiresAt: now() + MAX_AGE_MS,
        active,
        suspended,
      });
      return {
        token,
        revoke: () => {
          credentials.delete(key);
        },
      };
    },
    async verify(token: string, projectId: string) {
      prune();
      const lease = credentials.get(digest(token));
      if (!lease || lease.authority.projectId !== projectId || lease.suspended?.()) return null;
      return structuredClone(lease.authority);
    },
  };
};
