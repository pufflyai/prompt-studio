import { apiLogger } from "./lib/logger";

/** Local method completions may wake publication; only the persisted journal decides its work. */
export const createSqliteHistoryNotifications = (history: { revision(): number }) => {
  const listeners = new Set<() => void>();
  let closed = false;
  const failed = (err: unknown) =>
    apiLogger.warn({ err, event: "history.mutation.observer_failed" }, "Local history notification failed");
  const notify = (before: number) => {
    if (closed) return;
    try {
      if (before === history.revision()) return;
    } catch (error) {
      failed(error);
      return;
    }
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        // The source mutation is already committed. A wake failure cannot reverse its result.
        failed(error);
      }
    }
  };
  return {
    observe<T extends object>(service: T) {
      return Object.fromEntries(
        Object.entries(service).map(([name, method]) => [
          name,
          typeof method !== "function"
            ? method
            : (...args: never[]) => {
                if (closed || !listeners.size) return method.apply(service, args);
                const before = history.revision();
                let result: unknown;
                try {
                  result = method.apply(service, args);
                } catch (error) {
                  notify(before);
                  throw error;
                }
                // Observe both outcomes: physical cleanup can fail after its app transaction committed.
                if (result instanceof Promise)
                  void result.then(
                    () => notify(before),
                    () => notify(before),
                  );
                else notify(before);
                return result;
              },
        ]),
      ) as T;
    },
    subscribe(listener: () => void) {
      if (closed) throw new Error("SQLite history notifications are closed");
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close() {
      closed = true;
      listeners.clear();
    },
  };
};
