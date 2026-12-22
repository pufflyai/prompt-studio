import { apiLogger } from "../../lib/logger";

/** Device rows have no Replica clock. The preference owner invalidates before attempting a mutation. */
export const createPreferenceMutations = (outside: <T>(run: () => T) => T) => {
  let revision = crypto.randomUUID();
  const listeners = new Set<() => void>();
  const wake = (listener: () => void) =>
    outside(() => {
      try {
        listener();
      } catch (err) {
        apiLogger.warn({ err, event: "preferences.source_observer.failed" }, "Preference source observer failed");
      }
    });
  const progress = () => {
    for (const listener of listeners) wake(listener);
  };
  return {
    get revision() {
      return revision;
    },
    changed() {
      revision = crypto.randomUUID();
      progress();
    },
    invalidate() {
      revision = crypto.randomUUID();
    },
    progress,
    wake,
    watch(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
