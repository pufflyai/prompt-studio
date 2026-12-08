export interface TerminalSessionRequest {
  /** Command + args to run; defaults to the user's login shell when omitted. */
  command?: string[];
  /** Working directory; falls back to the extension's workspace root. */
  cwd?: string;
  /** Extra env vars merged over the inherited environment. */
  env?: Record<string, string>;
  /** Initial column count; the renderer can resize later. */
  cols: number;
  /** Initial row count; the renderer can resize later. */
  rows: number;
}

export interface TerminalSessionExit {
  code: number | null;
  signal: string | null;
}

export interface TerminalSessionError {
  message: string;
}

/**
 * Renderer-side projection of one terminal session. The host handle exposes a
 * single-consumer async iterable, which does not fit React, so renderers use
 * subscriptions instead. Real bridges and scripted stubs implement this shape.
 */
export interface TerminalSessionAdapter {
  readonly id: string;
  write(data: string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): Promise<void> | void;
  onData(handler: (chunk: Uint8Array) => void): () => void;
  /** Foreground process name updates, when the opener can report them (real PTYs). */
  onTitle?(handler: (title: string) => void): () => void;
  onExit(handler: (exit: TerminalSessionExit) => void): () => void;
  onError(handler: (error: TerminalSessionError) => void): () => void;
}

/** Renderer-side projection of the `terminal.session` capability. */
export interface TerminalBridge {
  openSession(request: TerminalSessionRequest): Promise<TerminalSessionAdapter>;
}
