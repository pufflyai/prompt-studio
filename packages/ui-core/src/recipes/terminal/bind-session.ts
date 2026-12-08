import type { TerminalSessionAdapter } from "./types";

/**
 * Minimal subset of xterm.js that the binding needs. Tests substitute a fake
 * sink so the wire-up logic can be exercised without a DOM.
 */
export interface TerminalSink {
  write(data: string | Uint8Array): void;
  onInput(handler: (data: string) => void): () => void;
  onResize(handler: (size: { cols: number; rows: number }) => void): () => void;
}

/**
 * Wires a {@link TerminalSink} (typically xterm.js) to a
 * {@link TerminalSessionAdapter}. Returns a disposer that detaches every
 * subscription it created. The session itself is *not* killed — owning the
 * session lifecycle is the caller's responsibility.
 */
export const bindSessionToSink = (sink: TerminalSink, session: TerminalSessionAdapter, isOpen: () => boolean) => {
  const disposers = [
    session.onData((chunk) => sink.write(chunk)),
    sink.onInput((data) => {
      if (isOpen()) session.write(data);
    }),
    sink.onResize(({ cols, rows }) => {
      if (isOpen()) session.resize(cols, rows);
    }),
  ];

  return () => {
    while (disposers.length > 0) {
      const dispose = disposers.pop();
      try {
        dispose?.();
      } catch {
        // Disposer errors during teardown are intentionally swallowed so a
        // partially-bound session still cleans up the remaining subscriptions.
      }
    }
  };
};
