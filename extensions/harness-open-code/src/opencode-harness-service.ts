import type { HarnessContext, HarnessSession } from "@pstdio/sdk/extensions";
import { createHarnessServerStore } from "./opencode-server";
import { createOpencodeService } from "./opencode-service";

type Scope = {
  abort: AbortController;
  pending: Set<Promise<unknown>>;
  sessions: Map<HarnessSession, string | undefined>;
  services: Set<string | undefined>;
};

export const createOpencodeHarnessService = (overrides: Parameters<typeof createOpencodeService>[0] = {}) => {
  // Native lifecycle spans host calls, whose narrowed context objects have distinct identities.
  const scopes = new Map<string | undefined, Scope>();
  const retired = new Set<string | undefined>();
  const services = new Map<string | undefined, Promise<ReturnType<typeof createOpencodeService>>>();
  const previous = new Set<Promise<ReturnType<typeof createOpencodeService>>>();
  let reuseExisting = true;
  let closing = Promise.resolve();

  const releasePrevious = () => {
    if (!previous.size) return;
    if ([...scopes.values()].some((scope) => scope.pending.size || scope.sessions.size)) return;
    const owned = [...previous];
    previous.clear();
    closing = closing
      .catch(() => {})
      .then(async () => {
        await Promise.all(owned.map(async (pending) => (await pending).dispose()));
      });
    // Keep cleanup failures available to the next caller and provider disposal.
    void closing.catch(() => {});
  };

  const scopeFor = (ctx: HarnessContext) => {
    if (retired.has(ctx.projectId)) throw new Error("OpenCode project context has been disposed.");
    let scope = scopes.get(ctx.projectId);
    if (!scope) {
      scope = { abort: new AbortController(), pending: new Set(), sessions: new Map(), services: new Set() };
      scopes.set(ctx.projectId, scope);
    }
    return scope;
  };

  return {
    run: <T>(ctx: HarnessContext, action: (signal: AbortSignal) => Promise<T>) => {
      const scope = scopeFor(ctx);
      const pending = Promise.resolve().then(() => {
        scope.abort.signal.throwIfAborted();
        return action(scope.abort.signal);
      });
      scope.pending.add(pending);
      const release = () => {
        scope.pending.delete(pending);
        releasePrevious();
      };
      void pending.then(release, release);
      return pending;
    },
    track: async (ctx: HarnessContext, session: HarnessSession, instructionsPath?: string) => {
      if (retired.has(ctx.projectId)) {
        await session.stop();
        throw new Error("OpenCode project context has been disposed.");
      }
      const scope = scopeFor(ctx);
      scope.sessions.set(session, instructionsPath);
      const release = () => {
        scope.sessions.delete(session);
        releasePrevious();
      };
      void session.done.then(release, release);
      return session;
    },
    get: async (ctx: HarnessContext, instructionsPath?: string) => {
      scopeFor(ctx).services.add(instructionsPath);
      let service = services.get(instructionsPath);
      if (!service) {
        service = closing
          .catch((error) => ctx.logger.error(`OpenCode server cleanup failed: ${String(error)}`))
          .then(() =>
            createOpencodeService({
              ...overrides,
              reuseExisting: instructionsPath ? false : reuseExisting,
              instructionsPath,
              // A private launch must never publish its authenticated endpoint as a shared server.
              serverStore: instructionsPath
                ? { read: async () => null, write: async () => {}, clear: async () => {} }
                : (overrides.serverStore ?? createHarnessServerStore(ctx.state)),
            }),
          );
        services.set(instructionsPath, service);
      }
      return service;
    },
    releaseSession: async (ctx: HarnessContext, instructionsPath?: string) => {
      if (!instructionsPath) return false;
      const scope = scopes.get(ctx.projectId);
      if (!scope || scope.pending.size || [...scope.sessions.values()].includes(instructionsPath)) return false;
      if ([...scopes].some(([other, active]) => other !== ctx.projectId && active.services.has(instructionsPath)))
        return false;
      const service = services.get(instructionsPath);
      if (!service) return false;
      services.delete(instructionsPath);
      scope.services.delete(instructionsPath);
      await (await service).dispose();
      return true;
    },
    invalidateAuthentication: async () => {
      for (const service of services.values()) previous.add(service);
      services.clear();
      // A discovered server may belong to another client. Leave it running and start a fresh owned one.
      reuseExisting = false;
      releasePrevious();
      await closing;
    },
    dispose: async (ctx: HarnessContext) => {
      retired.add(ctx.projectId);
      const scope = scopes.get(ctx.projectId);
      scope?.abort.abort();
      for (const key of scope?.services ?? []) {
        const service = services.get(key);
        if (service && ![...scopes].some(([consumer, active]) => !retired.has(consumer) && active.services.has(key)))
          (await service).cancelPendingStartup();
      }
      // Stop existing turns before waiting for reads. Retired scopes also stop any late-created
      // session in track(), while its pending startup keeps this connection available for abort.
      const stopped = await Promise.allSettled([...(scope?.sessions.keys() ?? [])].map((session) => session.stop()));
      // Pending native creation still needs this connection to abort a late session.
      await Promise.allSettled([...(scope?.pending ?? [])]);
      scopes.delete(ctx.projectId);
      const unused = [];
      for (const [key, service] of services) {
        if ([...scopes.values()].some((active) => active.services.has(key))) continue;
        services.delete(key);
        unused.push(service.then((current) => current.dispose()));
      }
      await Promise.all(unused);
      releasePrevious();
      await closing;
      const errors = stopped.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
      if (errors.length) throw new AggregateError(errors, "OpenCode session cleanup failed.");
    },
  };
};
