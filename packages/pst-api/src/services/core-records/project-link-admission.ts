import { AsyncLocalStorage } from "node:async_hooks";

/** One project lock spans relation edits and the app-row mutation they admit. */
export const createProjectLinkAdmission = (serial: <T>(projectId: string, run: () => Promise<T>) => Promise<T>) => {
  const context = new AsyncLocalStorage<{ projectId: string; active: boolean }>();
  const run = async <T>(projectId: string, action: () => Promise<T>) => {
    const parent = context.getStore();
    if (parent?.active) {
      if (parent.projectId !== projectId) return Promise.reject(new Error("Nested source belongs to another project"));
      return action();
    }
    return serial(projectId, async () => {
      const admission = { projectId, active: true };
      try {
        return await context.run(admission, action);
      } finally {
        admission.active = false;
      }
    });
  };
  return {
    run,
    active: (projectId: string) => {
      const current = context.getStore();
      return current?.projectId === projectId && current.active;
    },
    // Settlement work must take its own lock, even when scheduled by an admitted caller.
    fresh: <T>(projectId: string, action: () => Promise<T>) => context.exit(() => run(projectId, action)),
  };
};
