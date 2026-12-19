import type { RouteDeps } from "../../features/deps";
import { apiLogger } from "../../lib/logger";

/** Only the latest identity read may publish a login. Cached reads invalidate with the native account owner. */
export const createPersonalIdentity = (input: {
  account: Pick<RouteDeps["accountService"], "status"> & Partial<Pick<RouteDeps["accountService"], "watch">>;
  eventBus: RouteDeps["eventBus"];
  changed: () => void;
}) => {
  type Login = Awaited<ReturnType<typeof input.account.status>>["login"];
  let version: string | undefined;
  let revision = Object.freeze({ id: crypto.randomUUID() });
  let lifetime = new AbortController();
  let closed = false;
  let closeJob: Promise<void> | undefined;
  let generation = 0;
  let latest: Promise<Login> | undefined;
  let cached: Promise<Login> | undefined;
  const reads = new Set<Promise<Login>>();
  const listeners = new Set<() => void>();
  const visible = new Map<string, { table: string; id: string; projectId: string }>();
  const closedError = () => new Error("Personal identity is closed");
  const invalidate = (reason: Error) => {
    lifetime.abort(reason);
    revision = Object.freeze({ id: crypto.randomUUID() });
    lifetime = new AbortController();
    if (closed) lifetime.abort(reason);
    for (const listener of listeners) {
      try {
        listener();
      } catch (err) {
        apiLogger.warn({ err, event: "identity.observer.failed" }, "Personal identity observer failed");
      }
    }
  };
  const accept = (login: Login) => {
    const next = JSON.stringify(login && [login.managerOrigin, login.accountId, login.deviceId]);
    if (version === next) return;
    const previous = [...visible.values()];
    visible.clear();
    version = next;
    invalidate(new Error("Personal identity changed"));
    const failures: unknown[] = [];
    const notify = (run: () => void) => {
      try {
        run();
      } catch (error) {
        failures.push(error);
      }
    };
    for (const { table, id, projectId } of previous) {
      notify(() => input.eventBus.emit(table, "delete", { id }));
      if (table === "workspace_sessions") continue;
      notify(() =>
        input.eventBus.emit("resource_events", "set", {
          id: crypto.randomUUID(),
          resource: { type: table === "sessions" ? "session" : "workspace", id, projectId, extensionId: "pstdio" },
        }),
      );
    }
    notify(input.changed);
    if (failures.length) throw new AggregateError(failures, "Personal identity notifications failed");
  };
  const refresh = () => {
    if (closed) return Promise.reject(closedError());
    const started = ++generation;
    latest = input.account
      .status()
      .then(({ login }) => {
        if (closed) throw closedError();
        if (started !== generation) return latest!;
        accept(login);
        return login;
      })
      .catch((error) => {
        if (started === generation) cached = undefined;
        throw error;
      });
    cached = latest;
    const current = latest;
    reads.add(current);
    void current.then(
      () => reads.delete(current),
      () => reads.delete(current),
    );
    return latest;
  };
  const read = () => {
    if (closed) return Promise.reject(closedError());
    if (!input.account.watch) return refresh();
    if (!cached) return refresh();
    return cached;
  };
  const stop = input.account.watch?.(() => {
    if (closed) return;
    cached = undefined;
    invalidate(new Error("Personal identity needs refreshing"));
    void read().catch(() => {});
  });
  return {
    read,
    refresh,
    watch(listener: () => void) {
      if (closed) throw closedError();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get version() {
      return version;
    },
    get revision() {
      return revision;
    },
    get signal() {
      return lifetime.signal;
    },
    close() {
      if (closeJob) return closeJob;
      closed = true;
      generation++;
      invalidate(closedError());
      listeners.clear();
      cached = undefined;
      visible.clear();
      closeJob = (async () => {
        const [stopped] = await Promise.allSettled([Promise.resolve().then(() => stop?.()), ...reads]);
        if (stopped?.status === "rejected") throw stopped.reason;
      })();
      return closeJob;
    },
    remember: (table: string, id: string, projectId: string) => {
      if (!closed) visible.set(JSON.stringify([table, id]), { table, id, projectId });
    },
  };
};
