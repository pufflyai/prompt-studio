import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { PassThrough } from "node:stream";
import type { SpawnDeps } from "./codex-process";
import { generateCodexText } from "./generate-text";

const createPeer = (events: unknown[], keepOpen = false) => {
  const exit = Promise.withResolvers<{ code: number | null; signal: string | null }>();
  const peer = { args: [] as string[], cwd: undefined as string | undefined, prompt: "", killed: 0 };
  const spawnProcess: SpawnDeps["spawnProcess"] = (args, options) => {
    peer.args = args;
    peer.cwd = options?.cwd;
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    stdin.on("data", (chunk) => {
      peer.prompt += chunk;
    });
    stdin.on("end", () => {
      for (const event of events) stdout.write(`${typeof event === "string" ? event : JSON.stringify(event)}\n`);
      if (!keepOpen) stdout.end();
    });
    return {
      stdin,
      stdout,
      stderr: new PassThrough(),
      kill: () => {
        peer.killed++;
        exit.resolve({ code: null, signal: "SIGTERM" });
      },
      onExit: exit.promise,
    };
  };
  return { peer, spawnProcess };
};
const message = (text: string) => ({ type: "item.completed", item: { type: "agent_message", text } });

test("a prompt is answered from an ephemeral read-only run without tools or project instructions", async () => {
  const { peer, spawnProcess } = createPeer([
    "not json",
    message("Let me think."),
    message("Yes, go ahead."),
    { type: "turn.completed" },
  ]);
  const result = await generateCodexText(
    {
      system: 'Reply "briefly".\nOne line.',
      prompt: "Open a PR?",
      model: "gpt-small",
      params: { model_reasoning_effort: "low", service_tier: "default" },
    },
    spawnProcess,
  );
  expect(result).toEqual({ text: "Yes, go ahead." });
  expect(peer.prompt).toBe("Open a PR?");
  expect(peer.cwd).toBe(tmpdir());
  expect(peer.killed).toBe(1);
  for (const value of [
    "--ephemeral",
    "--ignore-user-config",
    "read-only",
    "gpt-small",
    "features.shell_tool=false",
    'model_reasoning_effort="low"',
    'developer_instructions="Reply \\"briefly\\".\\nOne line."',
  ])
    expect(peer.args).toContain(value);
  // The standard tier is the default and needs no override.
  expect(peer.args.some((value) => value.startsWith("service_tier"))).toBe(false);
});

test("a failed run reports why", async () => {
  const failed = createPeer([{ type: "turn.failed", error: { message: "Usage limit reached." } }]);
  await expect(generateCodexText({ prompt: "Hi" }, failed.spawnProcess)).rejects.toThrow("Usage limit reached.");
  const silent = createPeer([message("Partial")]);
  await expect(generateCodexText({ prompt: "Hi" }, silent.spawnProcess)).rejects.toThrow("returned no answer");
});

test("a cancelled prompt stops the process", async () => {
  const { peer, spawnProcess } = createPeer([], true);
  const controller = new AbortController();
  const answer = generateCodexText({ prompt: "Hi", signal: controller.signal }, spawnProcess);
  controller.abort(new Error("Closed."));
  await expect(answer).rejects.toThrow("Closed.");
  expect(peer.killed).toBe(1);
});
