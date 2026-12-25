import { existsSync } from "node:fs";
import { basename } from "node:path";
import type {
  ExtensionLoggerApi,
  ExtensionTerminalApi,
  TerminalEvent,
  TerminalSessionHandle,
  TerminalSessionRequest,
} from "pst-api-contracts/extension-kernel";
import { createExtensionProcessEnvironment } from "pst-extensions";
import { exitedWithin, signalProcessTree } from "./process-group";
import { terminalExitSignal } from "./terminal-exit-signal";
import { readTerminalForeground } from "./terminal-foreground";
import { prepareTerminalShell } from "./terminal-shell-integration";
import { createTerminalShellState } from "./terminal-shell-state";

// Single-consumer async queue bridging Bun.Terminal callbacks to events().
// `exit` is pushed last, then close() ends iteration.
export const createEventQueue = () => {
  const buffer: TerminalEvent[] = [];
  let closed = false;
  let wake: (() => void) | null = null;

  const notify = () => {
    const resume = wake;
    wake = null;
    resume?.();
  };

  return {
    push(event: TerminalEvent) {
      if (closed) return;
      buffer.push(event);
      notify();
    },
    close() {
      closed = true;
      notify();
    },
    async *drain() {
      while (true) {
        const next = buffer.shift();
        if (next) {
          yield next;
          continue;
        }
        if (closed) return;
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
    },
  };
};

// Resolves the shell to spawn when the request omits an explicit command.
// POSIX: $SHELL, then /bin/zsh -> /bin/bash -> /bin/sh. Windows: %ComSpec%, then powershell.exe.
const resolveShellCommand = () => {
  if (process.platform === "win32") {
    const comspec = process.env.ComSpec;
    return [comspec && existsSync(comspec) ? comspec : "powershell.exe"];
  }
  const candidates = [process.env.SHELL, "/bin/zsh", "/bin/bash", "/bin/sh"].filter(Boolean) as string[];
  const shell = candidates.find((candidate) => existsSync(candidate));
  if (!shell) throw new Error("TerminalShellNotFound: no shell binary resolved on this host");
  return [shell];
};

const resolveCommand = (command: TerminalSessionRequest["command"]) =>
  command && command.length > 0 ? command : resolveShellCommand();

const resolveWorkingDirectory = (cwd: TerminalSessionRequest["cwd"]) => {
  if (cwd && !existsSync(cwd)) {
    throw new Error(`Terminal working directory does not exist: ${cwd}`);
  }
  return cwd;
};

const TITLE_POLL_INTERVAL_MS = 1000;
const TERMINAL_OUTPUT_DRAIN_TIMEOUT_MS = 1_000;

/** How long a session may take to honour its stop signal before the host force-kills it. */
const KILL_ESCALATION_MS = 500;

const createTerminalEnv = (requestEnv: TerminalSessionRequest["env"]) => {
  const env = createExtensionProcessEnvironment(process.env, requestEnv);
  const hasExplicitTerm = Boolean(requestEnv?.TERM);
  const hasExplicitColorTerm = Boolean(requestEnv?.COLORTERM);

  if (!hasExplicitTerm && (!env.TERM || env.TERM === "dumb")) env.TERM = "xterm-256color";
  if (!hasExplicitColorTerm && !env.COLORTERM) env.COLORTERM = "truecolor";

  return env;
};

interface TerminalSession {
  label: string;
  pid: number;
  atPrompt(): boolean;
  kill(signal?: NodeJS.Signals): Promise<void>;
}

/**
 * Host PTY supervisor built on Bun's native terminal API (`new Bun.Terminal` +
 * `Bun.spawn(cmd, { terminal })`). Owns a per-supervisor session registry; `dispose`
 * force-kills every live session. Logs lifecycle only — never PTY content.
 */
export const createTerminalSupervisor = (input: { logger: ExtensionLoggerApi; admit?: () => boolean }) => {
  const { logger } = input;
  const sessions = new Map<string, TerminalSession>();

  const api: ExtensionTerminalApi = {
    openSession(request) {
      if (input.admit?.() === false) throw new Error("Runtime is shutting down");
      const command = resolveCommand(request.command);
      const cwd = resolveWorkingDirectory(request.cwd);
      const env = createTerminalEnv(request.env);
      const id = crypto.randomUUID();
      const queue = createEventQueue();
      const terminalOutputEnded = Promise.withResolvers<void>();
      const shellState = createTerminalShellState(id);
      const shell = prepareTerminalShell(command, env, id);

      const child = (() => {
        try {
          return Bun.spawn(shell.command, {
            cwd,
            env: shell.env,
            terminal: {
              cols: request.cols,
              rows: request.rows,
              name: env.TERM ?? "xterm-256color",
              data: (_terminal, chunk) => {
                const output = shellState.onData(chunk);
                if (output.length > 0) queue.push({ kind: "data", chunk: output });
              },
              exit: () => terminalOutputEnded.resolve(),
            },
            windowsHide: true,
          });
        } catch (error) {
          shell.dispose();
          throw error;
        }
      })();
      const terminal = child.terminal;
      if (!terminal) {
        child.kill();
        shell.dispose();
        throw new Error("TerminalSessionOpenFailed: PTY was not attached");
      }

      const fallbackTitle = basename(command[0]);
      let lastTitle = "";
      const publishTitle = (title: string) => {
        if (title === lastTitle) return;
        lastTitle = title;
        queue.push({ kind: "title", title });
      };
      // Publish the launched process name right away — deterministic and free of
      // the PTY foreground-group race at spawn — then track the live foreground.
      publishTitle(fallbackTitle);
      // Each probe is scheduled after the last one settles, so a slow probe never piles up.
      let closed = false;
      let titlePoll: ReturnType<typeof setTimeout> | undefined;
      const pollTitle = async () => {
        const title = (await readTerminalForeground(child.pid))?.name || fallbackTitle;
        if (closed) return;
        publishTitle(title);
        titlePoll = setTimeout(pollTitle, TITLE_POLL_INTERVAL_MS);
      };
      titlePoll = setTimeout(pollTitle, TITLE_POLL_INTERVAL_MS);

      void child.exited.then(async (code) => {
        closed = true;
        clearTimeout(titlePoll);
        sessions.delete(id);
        shell.dispose();
        // ConPTY can deliver its final output after the shell exits. Bound the wait in case a
        // descendant keeps the console open, then publish the process exit as the final event.
        if (process.platform === "win32")
          await exitedWithin(terminalOutputEnded.promise, TERMINAL_OUTPUT_DRAIN_TIMEOUT_MS);
        logger.info("terminal session exited", { id, code });
        queue.push({ kind: "exit", code, signal: terminalExitSignal(child.signalCode) });
        queue.close();
        terminal.close();
      });

      // SIGHUP is what a closed terminal sends: shells exit on a hangup even when they ignore
      // SIGTERM. The shell exiting does not prove its jobs are gone, because a background
      // process can ignore the hangup and keep the group alive, so always sweep the group with
      // SIGKILL. Settling on exit or on the deadline keeps a closed tab from hanging its caller.
      const kill = async (signal: NodeJS.Signals = "SIGHUP") => {
        // Stop input before signalling: Windows can close the PTY pipe before exit resolves.
        closed = true;
        clearTimeout(titlePoll);
        logger.info("terminal session kill", { id, signal });
        await signalProcessTree(child, signal);
        const stopped = await exitedWithin(child.exited, KILL_ESCALATION_MS);

        await signalProcessTree(child, "SIGKILL");
        if (!stopped) await exitedWithin(child.exited, KILL_ESCALATION_MS);
      };

      let consumed = false;
      const handle: TerminalSessionHandle = {
        id,
        write: (data) => {
          if (closed || input.admit?.() === false) return;
          shellState.onInput(data);
          terminal.write(data);
        },
        resize: (cols, rows) => {
          if (closed) return;
          terminal.resize(cols, rows);
        },
        kill,
        events: () => {
          if (consumed) throw new Error(`Terminal session ${id} already has an active iterator`);
          consumed = true;
          return queue.drain();
        },
      };

      sessions.set(id, { label: fallbackTitle, pid: child.pid, atPrompt: shellState.atPrompt, kill });
      logger.info("terminal session opened", { id, pid: child.pid });
      return handle;
    },
  };

  const dispose = async () => {
    await Promise.all([...sessions.values()].map((session) => session.kill("SIGKILL")));
    sessions.clear();
  };

  const activity = async () => {
    const entries = await Promise.all(
      [...sessions].map(async ([id, session]) => {
        const foreground = session.atPrompt() && (await readTerminalForeground(session.pid));
        const busy = !foreground || foreground.group !== session.pid || !session.atPrompt();
        return busy ? { id, label: session.label } : null;
      }),
    );
    return entries.filter((entry) => entry !== null);
  };

  return { activity, api, dispose };
};
