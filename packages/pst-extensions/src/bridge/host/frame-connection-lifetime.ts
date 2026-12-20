interface FrameConnection {
  close(): void;
}

/** StrictMode and retained views can release effects while the browsing context stays live. */
export const createFrameConnectionLifetime = (isCurrent: () => boolean) => {
  const handshake = new AbortController();
  let connection: FrameConnection | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    handshake.abort();
    connection?.close();
    connection = undefined;
  };
  return {
    signal: handshake.signal,
    attach(next: FrameConnection) {
      if (disposed || !isCurrent()) {
        dispose();
        next.close();
        return false;
      }
      connection = next;
      return true;
    },
    dispose,
    releaseIfDetached() {
      queueMicrotask(() => {
        if (!isCurrent()) dispose();
      });
    },
  };
};
