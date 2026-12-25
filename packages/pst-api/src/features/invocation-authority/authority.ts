import { createHash, randomBytes } from "node:crypto";
import type { InvocationAuthority, InvocationSubject } from "pst-api-contracts/extension-kernel";

import { cliBinding } from "./cli";

const PROOF_TTL_MS = 10_000;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

interface TaskLease {
  lifetime: AbortController;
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
  const proofs = new Map<
    string,
    { key: string; until: number; signal: AbortSignal; timer: ReturnType<typeof setTimeout> }
  >();
  const anonymous = (projectId: string): InvocationAuthority => ({ version: 1, projectId, deviceId, subject: null });
  const revoke = (key: string) => {
    const lease = credentials.get(key);
    if (!lease) return;
    credentials.delete(key);
    clearTimeout(lease.timer);
    lease.lifetime.abort();
    lease.controller.abort();
  };
  const lookup = (key: string) => {
    const lease = credentials.get(key);
    if (!lease) return;
    if (lease.expiresAt <= now() || !lease.active()) {
      revoke(key);
      return;
    }
    if (!lease.suspended?.()) return lease;
  };
  const resolve = (token: string, projectId: string) => {
    const key = digest(token);
    const proof = proofs.get(key);
    if (proof) {
      proofs.delete(key);
      clearTimeout(proof.timer);
      if (proof.until <= now() || proof.signal.aborted) return null;
    }
    const lease = lookup(proof?.key ?? key);
    if (!lease || lease.authority.projectId !== projectId) return null;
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
      const token = randomBytes(32).toString("base64url");
      const key = digest(token);
      const timer = setTimeout(() => revoke(key), MAX_AGE_MS);
      timer.unref();
      const lease = {
        authority: { ...anonymous(projectId), subject: { ...subject } },
        expiresAt: now() + MAX_AGE_MS,
        lifetime: new AbortController(),
        active,
        suspended,
        controller: new AbortController(),
        timer,
      };
      credentials.set(key, lease);
      return {
        token,
        bindCli: cliBinding(() => {
          if (!lookup(key)) return;
          const proof = randomBytes(32).toString("base64url");
          const id = digest(proof);
          if (proofs.size >= 1024) return;
          const timer = setTimeout(() => proofs.delete(id), PROOF_TTL_MS);
          timer.unref();
          proofs.set(id, { key, until: now() + PROOF_TTL_MS, signal: lease.controller.signal, timer });
          return proof;
        }, lease.lifetime.signal),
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
