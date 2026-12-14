// The workspace relay permits 16 active requests. Leave room for module
// preloads, web sockets and response bodies still streaming after headers.
export function createPreviewFetch(send: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  const waiting = new Set<() => void>();
  let active = 0;
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    signal?.throwIfAborted();
    if (active < 5) active++;
    else {
      await new Promise<void>((resolve, reject) => {
        const cancel = () => {
          waiting.delete(resume);
          reject(signal?.reason);
        };
        const resume = () => {
          signal?.removeEventListener("abort", cancel);
          resolve();
        };
        waiting.add(resume);
        signal?.addEventListener("abort", cancel, { once: true });
      });
    }
    try {
      return await send(input, init);
    } finally {
      const next = waiting.values().next().value;
      if (next) {
        waiting.delete(next);
        next();
      } else active--;
    }
  };
}
