import type { ProjectState } from "./project-runtime-state";

/** Stop catalog ingress and drain its installations before the Records owner closes any Store. */
export const createRuntimeCatalogLifecycle = (input: {
  states: ReadonlyMap<string, ProjectState>;
  lifetime: AbortController;
  closeSubscriptions(): void;
}) => {
  let closing: Promise<void> | undefined;
  const jobs = new Set<Promise<unknown>>();
  const own =
    <Arguments extends unknown[], Value>(operation: (...args: Arguments) => Promise<Value>) =>
    async (...args: Arguments) => {
      input.lifetime.signal.throwIfAborted();
      const work = operation(...args);
      jobs.add(work);
      try {
        const value = await work;
        input.lifetime.signal.throwIfAborted();
        return value;
      } finally {
        jobs.delete(work);
      }
    };
  const close = () => {
    if (closing) return closing;
    const reason = new Error("Project runtime catalog is closed");
    input.lifetime.abort(reason);
    for (const state of input.states.values()) state.lifetime.abort(reason);
    closing = (async () => {
      await Promise.all([...input.states.values()].map((state) => state.executions.pauseInstallation()));
      await Promise.allSettled([...input.states.values()].map((state) => state.loading));
      await Promise.allSettled([...jobs]);
      for (const state of input.states.values()) state.executions.replaceBackends();
      input.closeSubscriptions();
    })();
    return closing;
  };
  return { own, close };
};
