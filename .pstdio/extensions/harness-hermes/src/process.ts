import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface HermesProcessOptions {
  /** Full command prefix, such as [bun, fake-hermes.ts]. Tests and custom installs set it. */
  command?: string[];
  env?: Record<string, string>;
  cwd?: string;
  signal?: AbortSignal;
}

/**
 * Use an existing Hermes binary: PSTDIO_HERMES_BINARY, the existing Prompt Studio tools folder, or PATH.
 * Harness contexts cannot read extension settings, so the `binary` setting is an environment variable.
 */
export const resolveHermesCommand = (env: Record<string, string | undefined> = process.env) => {
  if (env.PSTDIO_HERMES_BINARY) return [env.PSTDIO_HERMES_BINARY];
  const home = env.PSTDIO_HOME || join(env.HOME || homedir(), ".pstdio");
  const managed = join(home, "tools", "hermes", "bin", "hermes");
  return [existsSync(managed) ? managed : "hermes"];
};

export const SESSION_SCOPED_ENV = ["PSTDIO_SESSION_ID", "PSTDIO_PROJECT_ID"] as const;

const terminate = (child: ChildProcessWithoutNullStreams, signal: NodeJS.Signals) => {
  if (!child.pid) return;
  try {
    if (process.platform === "win32") child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
};

export const startHermesProcess = (args: string[], options: HermesProcessOptions = {}) => {
  options.signal?.throwIfAborted();
  const [command, ...prefix] = options.command ?? resolveHermesCommand();
  // Hermes runs every chat turn and its tools inside one shared gateway daemon, which keeps the
  // environment of whichever client started it. Session- or project-specific variables would leak
  // into later turns of other sessions and projects, so none are passed; tools resolve the project
  // from the workspace's .pstdio/config.json and the supervisor passes its session id explicitly.
  const env: Record<string, string | undefined> = { ...process.env, ...options.env };
  for (const name of SESSION_SCOPED_ENV) delete env[name];
  const child = spawn(command!, [...prefix, ...args], {
    cwd: options.cwd,
    env,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    detached: process.platform !== "win32",
  }) as ChildProcessWithoutNullStreams;
  let diagnostics = "";
  child.stderr.on("data", (chunk) => {
    diagnostics = (diagnostics + chunk.toString()).slice(-4096);
  });
  child.stdin.on("error", () => {});
  let closed = false;
  const exited = new Promise<{ code: number | null; signal: string | null }>((resolve, reject) => {
    child.once("error", (error: NodeJS.ErrnoException) =>
      reject(
        error.code === "ENOENT"
          ? new Error(
              "Hermes was not found on the API host. Put an existing Hermes binary on PATH or set PSTDIO_HERMES_BINARY.",
              { cause: error },
            )
          : error,
      ),
    );
    child.once("close", (code, signal) => {
      closed = true;
      resolve({ code, signal });
    });
  });
  void exited.catch(() => {});
  let stopping: Promise<void> | undefined;
  // SIGINT first: Hermes ends an interrupted turn with exit code 130 and keeps its session.
  const stop = () =>
    (stopping ??= (async () => {
      if (closed) return;
      terminate(child, "SIGINT");
      const timer = setTimeout(() => terminate(child, "SIGKILL"), 3000);
      timer.unref();
      await exited.catch(() => {});
      clearTimeout(timer);
    })());
  const abort = () => void stop();
  options.signal?.addEventListener("abort", abort, { once: true });
  void exited.finally(() => options.signal?.removeEventListener("abort", abort)).catch(() => {});
  return { child, exited, stop, diagnostics: () => diagnostics };
};

/** JSON Lines from a stream. Non-JSON lines (banners, warnings) are skipped. */
export async function* jsonLines(stream: AsyncIterable<Buffer | Uint8Array | string>) {
  const decoder = new TextDecoder();
  let pending = "";
  const parse = (line: string) => {
    try {
      const value = JSON.parse(line) as unknown;
      return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
    } catch {
      return undefined;
    }
  };
  for await (const chunk of stream) {
    pending += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
    let end = pending.indexOf("\n");
    while (end !== -1) {
      const record = parse(pending.slice(0, end).trim());
      pending = pending.slice(end + 1);
      if (record) yield record;
      end = pending.indexOf("\n");
    }
  }
  const record = parse((pending + decoder.decode()).trim());
  if (record) yield record;
}
