import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import type { HarnessStartInput } from "@pstdio/sdk/extensions";
import { defaultSpawnProcess, resolveCodexCommand, type SpawnDeps } from "./codex-process";

// TODO(SDK): use HarnessGenerateTextInput once the released SDK exports it.
export interface GenerateTextInput extends Pick<HarnessStartInput, "model" | "params"> {
  system?: string;
  prompt: string;
  signal?: AbortSignal;
}

// Codex has no switch for a session without tools, so each source of tools is turned off.
const DISABLED_FEATURES = [
  "shell_tool",
  "unified_exec",
  "apps",
  "plugins",
  "multi_agent",
  "hooks",
  "image_generation",
  "browser_use",
  "computer_use",
  "goals",
];

const textArgs = (input: GenerateTextInput) => {
  const { model_reasoning_effort: effort, service_tier: tier } = input.params ?? {};
  const config = [
    'approval_policy="never"',
    'web_search="disabled"',
    // Global instructions are for coding sessions, not for a one-off answer.
    "project_doc_max_bytes=0",
    ...DISABLED_FEATURES.map((feature) => `features.${feature}=false`),
    ...(typeof effort === "string" ? [`model_reasoning_effort=${JSON.stringify(effort)}`] : []),
    ...(typeof tier === "string" && tier !== "default" ? [`service_tier=${JSON.stringify(tier)}`] : []),
    // A JSON string is also a valid TOML string.
    ...(input.system ? [`developer_instructions=${JSON.stringify(input.system)}`] : []),
  ];
  return [
    "exec",
    "--json",
    "--ephemeral",
    "--skip-git-repo-check",
    "--ignore-user-config",
    "--ignore-rules",
    "--sandbox",
    "read-only",
    ...(input.model ? ["--model", input.model] : []),
    ...config.flatMap((value) => ["--config", value]),
    "-",
  ];
};

interface ExecEvent {
  type?: string;
  message?: string;
  error?: { message?: string };
  item?: { type?: string; text?: string };
}

const readEvent = (line: string): ExecEvent | undefined => {
  try {
    return JSON.parse(line) as ExecEvent;
  } catch {
    return undefined;
  }
};

const spawnText: SpawnDeps["spawnProcess"] = (args, options) => {
  // cmd.exe would parse the instructions in the arguments.
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(resolveCodexCommand()))
    throw new Error("Install the Codex executable to use it for short answers.");
  return defaultSpawnProcess(args, options);
};

/** Answers one prompt outside any session. */
export const generateCodexText = async (input: GenerateTextInput, spawnProcess = spawnText) => {
  const { signal } = input;
  signal?.throwIfAborted();
  // The temporary folder has no project files or instructions.
  const child = spawnProcess(textArgs(input), { cwd: tmpdir() });
  const failed = Promise.withResolvers<never>();
  // Cleanup can finish before anyone awaits a late failure.
  failed.promise.catch(() => {});
  const abort = () => failed.reject(signal!.reason);
  signal?.addEventListener("abort", abort, { once: true });
  child.stderr.resume();
  // The exit reports why Codex stopped reading.
  child.stdin.on("error", () => {});
  const read = async () => {
    let text: string | undefined;
    let error: string | undefined;
    for await (const line of createInterface({ input: child.stdout })) {
      const event = readEvent(line);
      // Codex can comment before it answers; the last message is the answer.
      if (event?.type === "item.completed" && event.item?.type === "agent_message") text = event.item.text;
      if (event?.type === "error") error = event.message;
      if (event?.type === "turn.failed") error = event.error?.message ?? error;
      if (event?.type === "turn.completed") return { text, error: undefined };
    }
    return { text: undefined, error };
  };
  try {
    child.stdin.end(input.prompt);
    const { text, error } = await Promise.race([read(), failed.promise]);
    if (!text) throw new Error(error || "Codex returned no answer.");
    return { text };
  } finally {
    signal?.removeEventListener("abort", abort);
    child.kill();
    const { pid } = child;
    // A process that ignores the request to stop must not outlive its answer.
    const force = setTimeout(() => {
      try {
        if (pid && process.platform !== "win32") process.kill(-pid, "SIGKILL");
      } catch {}
    }, 1_000);
    void child.onExit.then(() => clearTimeout(force));
    child.stdout.destroy();
  }
};
