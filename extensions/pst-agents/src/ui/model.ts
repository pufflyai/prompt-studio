export function mergePage<T extends { id: string }>(fresh: readonly T[], retained: readonly T[]) {
  const ids = new Set(fresh.map((item) => item.id));
  return [...fresh, ...retained.filter((item) => !ids.has(item.id))];
}

export function createTaskSender<T extends { requestId?: string }>(
  submit: (input: { key: string; prompt: string }) => Promise<T>,
) {
  let request: { key: string; prompt: string } | undefined;
  let pending = false;
  return async (prompt: string, enabled: boolean) => {
    if (!enabled) throw new Error("Turn the agent On to submit this draft.");
    if (pending) return;
    if (!request || request.prompt !== prompt) request = { key: crypto.randomUUID(), prompt };
    pending = true;
    try {
      const result = await submit(request);
      if (result.requestId) request = undefined;
      return result;
    } finally {
      pending = false;
    }
  };
}

export function createLoader<T>(read: () => Promise<T>, subscribe: (refresh: () => void) => () => void) {
  let state: { data?: T; error?: string; loading: boolean } = { loading: true };
  let generation = 0;
  let stopped = false;
  const listeners = new Set<() => void>();
  const publish = () => {
    for (const listener of listeners) listener();
  };
  const refresh = async () => {
    const request = ++generation;
    state = { ...state, loading: true, error: undefined };
    publish();
    try {
      const data = await read();
      if (!stopped && request === generation) state = { data, loading: false };
    } catch (error) {
      if (!stopped && request === generation) state = { ...state, error: String(error), loading: false };
    }
    if (!stopped && request === generation) publish();
  };
  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start() {
      stopped = false;
      const stop = subscribe(() => {
        void refresh();
      });
      void refresh();
      return () => {
        stopped = true;
        generation++;
        stop();
      };
    },
    refresh,
  };
}
