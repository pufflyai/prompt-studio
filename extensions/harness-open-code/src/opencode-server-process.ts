import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { resolveOpencodeCommand } from "./cli";
import { opencodeInstructionEnvironment } from "./opencode-instructions";

export type OpencodeServer = { url: string; readonly running: boolean; dispose: () => Promise<void> };
export type OpencodeServerOptions = { host: string; port: number; signal: AbortSignal; instructionsPath?: string };
export type OpencodeServerStarter = (options: OpencodeServerOptions) => Promise<OpencodeServer>;

export const opencodeServerCommand = (file: string, platform: NodeJS.Platform = process.platform) => {
  const shell = platform === "win32" && /\.(cmd|bat)$/i.test(file);
  return { file: shell ? `"${file}"` : file, shell };
};

export const startOpencodeServer = async (
  options: OpencodeServerOptions,
  command = [resolveOpencodeCommand()],
  environment: NodeJS.ProcessEnv = process.env,
) => {
  const { host, port, signal } = options;
  signal.throwIfAborted();
  const [file, ...args] = command;
  const launcher = opencodeServerCommand(file!);
  const password = crypto.randomUUID();
  const child = spawn(launcher.file, [...args, "serve", "--hostname", host, "--port", String(port)], {
    env: { ...opencodeInstructionEnvironment(environment, options.instructionsPath), OPENCODE_PASSWORD: password },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    signal,
    shell: launcher.shell,
  });
  const exited = new Promise<void>((resolve) => child.once("close", () => resolve()));
  let closing: Promise<void> | undefined;
  const dispose = () =>
    (closing ??= (async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await exited;
    })());
  const reader = createInterface({ input: child.stdout });
  const errors = createInterface({ input: child.stderr });
  let stderrTail = "";
  errors.on("line", (line) => {
    stderrTail = `${stderrTail}\n${line}`.trim().slice(-8000);
  });
  let timeout: ReturnType<typeof setTimeout> | undefined;

  try {
    const url = await new Promise<string>((resolve, reject) => {
      let address: string | undefined;
      timeout = setTimeout(
        () => reject(new Error(`Timed out waiting for Opencode server URL.\n${stderrTail}`)),
        120_000,
      );
      child.once("error", reject);
      reader.on("line", (line) => {
        const prefix = "server listening on ";
        if (line.trim().startsWith(prefix)) address = line.trim().slice(prefix.length).trim();
        if (address && password) {
          const endpoint = new URL(address);
          endpoint.username = "opencode";
          endpoint.password = password;
          resolve(endpoint.href.replace(/\/$/, ""));
        }
      });
      reader.once("close", () => reject(new Error(`Opencode server exited before publishing its URL.\n${stderrTail}`)));
    });
    return {
      url,
      get running() {
        return child.exitCode === null && child.signalCode === null;
      },
      dispose,
    };
  } catch (error) {
    await dispose();
    throw error;
  } finally {
    clearTimeout(timeout);
    reader.close();
    errors.close();
    // The server keeps logging after readiness. Drain both pipes for its whole lifetime.
    child.stdout.resume();
    child.stderr.resume();
  }
};
