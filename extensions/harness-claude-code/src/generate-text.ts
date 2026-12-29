import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import type { HarnessStartInput } from "@pstdio/sdk/extensions";
import { stopProcessTree } from "./process-tree";

// TODO(SDK): use HarnessGenerateTextInput once the released SDK exports it.
export interface GenerateTextInput extends Pick<HarnessStartInput, "model" | "params"> {
  system?: string;
  prompt: string;
  signal?: AbortSignal;
}

const MAX_OUTPUT_CHARS = 1_000_000;

const textArgs = (input: GenerateTextInput) => {
  const thinking = input.params?.thinking;
  return [
    "--print",
    "--output-format",
    "json",
    // Text only: no tools, MCP servers, settings files, commands or saved session.
    "--tools",
    "",
    "--strict-mcp-config",
    "--setting-sources",
    "",
    "--disable-slash-commands",
    "--no-session-persistence",
    ...(input.system ? ["--system-prompt", input.system] : []),
    ...(input.model ? ["--model", input.model] : []),
    ...(typeof thinking === "string" ? ["--effort", thinking] : []),
  ];
};

const readResult = (stdout: string) => {
  const line = stdout.trim().split("\n").at(-1) ?? "";
  try {
    return JSON.parse(line) as { type?: string; is_error?: boolean; result?: unknown };
  } catch {
    throw new Error("Claude Code closed before it returned an answer.");
  }
};

/** Answers one prompt outside any session. */
export const generateClaudeText = async (input: GenerateTextInput, command: string[]) => {
  const { signal } = input;
  signal?.throwIfAborted();
  // No shell: the system prompt is an argument and must never be parsed as a command.
  const child = spawn(command[0]!, [...command.slice(1), ...textArgs(input)], {
    // The temporary folder has no project files or instructions.
    cwd: tmpdir(),
    env: { ...process.env, CLAUDECODE: "" },
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    detached: process.platform !== "win32",
  });
  const failed = Promise.withResolvers<never>();
  // Cleanup can finish before anyone awaits a late failure.
  failed.promise.catch(() => {});
  let stdout = "";
  const exited = new Promise<void>((resolve) => {
    child.once("close", () => resolve());
    child.once("error", () => {
      failed.reject(new Error("Claude Code could not start."));
      resolve();
    });
  });
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
    if (stdout.length > MAX_OUTPUT_CHARS) failed.reject(new Error("Claude Code returned too much output."));
  });
  child.stderr.resume();
  // The exit reports why Claude stopped reading.
  child.stdin.on("error", () => {});
  const abort = () => failed.reject(signal!.reason);
  signal?.addEventListener("abort", abort, { once: true });
  try {
    child.stdin.end(input.prompt);
    await Promise.race([exited, failed.promise]);
    // A start failure also ends the process; report it instead of the empty output.
    if (!child.pid) await failed.promise;
    const { type, is_error: isError, result } = readResult(stdout);
    if (type !== "result" || typeof result !== "string") throw new Error("Claude Code returned no answer.");
    if (isError) throw new Error(result || "Claude Code could not answer.");
    return { text: result };
  } finally {
    signal?.removeEventListener("abort", abort);
    await stopProcessTree(child, exited);
  }
};
