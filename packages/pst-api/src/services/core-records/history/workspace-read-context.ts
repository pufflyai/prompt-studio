import type { createPersonalIdentity } from "../../personal-history/identity";
import { readPersonalPrincipal } from "../../personal-history/principal";
import { recordModelError } from "../../records/read-model-inputs";

export type WorkspaceReadPrincipal = Awaited<ReturnType<typeof readPersonalPrincipal>> & {
  version: string | undefined;
};
export const sameWorkspacePrincipal = (first: WorkspaceReadPrincipal, second: WorkspaceReadPrincipal) =>
  first.version === second.version &&
  JSON.stringify(first.login && [first.login.managerOrigin, first.login.accountId, first.login.deviceId]) ===
    JSON.stringify(second.login && [second.login.managerOrigin, second.login.accountId, second.login.deviceId]);

/** One physical reader owner; identity and Records remain borrowed until all admitted jobs settle. */
export const createWorkspaceReadContext = (input: {
  identity: ReturnType<typeof createPersonalIdentity>;
  signal?: AbortSignal;
}) => {
  const lifetime = new AbortController();
  const signal = input.signal ? AbortSignal.any([input.signal, lifetime.signal]) : lifetime.signal;
  const closed = new Error("History workspace reader is closed");
  const jobs = new Map<Promise<unknown>, AbortSignal>();
  let closing: Promise<void> | undefined;
  const check = (active: AbortSignal) => {
    signal.throwIfAborted();
    active.throwIfAborted();
    if (closing) throw closed;
  };
  const assertCurrent = (principal: WorkspaceReadPrincipal, active: AbortSignal) => {
    check(active);
    if (
      principal.signal.aborted ||
      principal.signal !== input.identity.signal ||
      principal.revision !== input.identity.revision.id ||
      principal.version !== input.identity.version
    )
      throw recordModelError("model_read_stale", "History identity needs a current authority read");
  };
  return {
    check,
    assertCurrent,
    async principal(active: AbortSignal) {
      check(active);
      const current = await readPersonalPrincipal(input.identity, active);
      const principal = { ...current, version: input.identity.version };
      assertCurrent(principal, active);
      return principal;
    },
    run<T>(upstream: AbortSignal | undefined, task: (active: AbortSignal) => Promise<T>): Promise<T> {
      const active = upstream ? AbortSignal.any([signal, upstream]) : signal;
      try {
        check(active);
      } catch (error) {
        return Promise.reject(error);
      }
      const job = Promise.resolve().then(() => {
        check(active);
        return task(active);
      });
      jobs.set(job, active);
      void job.then(
        () => jobs.delete(job),
        () => jobs.delete(job),
      );
      return job;
    },
    close() {
      if (closing) return closing;
      const pending = [...jobs];
      closing = Promise.resolve().then(async () => {
        const results = await Promise.allSettled(pending.map(([job]) => job));
        const failures = results.flatMap((result, index) => {
          const active = pending[index]![1];
          return result.status === "rejected" && !(active.aborted && result.reason === active.reason)
            ? [result.reason]
            : [];
        });
        if (failures.length === 1) throw failures[0];
        if (failures.length) throw new AggregateError(failures, "History workspace reader cleanup failed");
      });
      lifetime.abort(closed);
      return closing;
    },
  };
};
