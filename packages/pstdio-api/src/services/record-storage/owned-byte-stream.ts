/** A stream remains owned after its opening request returns; project/space teardown drains it. */
export const ownByteStream = (
  source: ReadableStream<Uint8Array>,
  input: { signal?: AbortSignal; release: () => void },
) => {
  const reader = source.getReader();
  let ended = false;
  let controller: ReadableStreamDefaultController<Uint8Array>;
  let closing: Promise<void> | undefined;
  const release = () => {
    input.signal?.removeEventListener("abort", abort);
    input.release();
  };
  const cancel = (reason?: unknown) => {
    if (closing) return closing;
    if (ended) return Promise.resolve();
    ended = true;
    release();
    closing = reader.cancel(reason).finally(() => reader.releaseLock());
    return closing;
  };
  const close = async (reason = new Error("Record asset stream closed")) => {
    if (ended) return closing;
    controller.error(reason);
    await cancel(reason);
  };
  const abort = () => {
    void close(input.signal?.reason).catch(() => {});
  };
  const stream = new ReadableStream<Uint8Array>({
    start(current) {
      controller = current;
      input.signal?.addEventListener("abort", abort, { once: true });
      if (input.signal?.aborted) abort();
    },
    async pull(current) {
      try {
        const next = await reader.read();
        if (ended) return;
        if (next.done) {
          ended = true;
          reader.releaseLock();
          release();
          current.close();
        } else current.enqueue(next.value);
      } catch (error) {
        if (ended) return;
        try {
          await cancel(error);
        } finally {
          current.error(error);
        }
      }
    },
    cancel,
  });
  return { stream, close, ended: () => ended };
};
