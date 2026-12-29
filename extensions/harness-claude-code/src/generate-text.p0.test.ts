import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateClaudeText } from "./generate-text";

let directory: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "claude-text-"));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

const command = (behavior: string) => [
  process.execPath,
  join(import.meta.dir, "generate-text.fixture.ts"),
  directory,
  behavior,
];
const started = () =>
  JSON.parse(readFileSync(join(directory, "started.json"), "utf8")) as {
    pid: number;
    args: string[];
    prompt: string;
    cwd: string;
  };

test("a prompt is answered without tools, project settings or a saved session", async () => {
  const result = await generateClaudeText(
    { system: "Reply briefly.", prompt: "Open a PR?", model: "haiku", params: { thinking: "low" } },
    command("answer"),
  );
  expect(result).toEqual({ text: "Yes, go ahead." });
  const { args, prompt, cwd } = started();
  const flagValue = (flag: string) => args[args.indexOf(flag) + 1];
  expect(prompt).toBe("Open a PR?");
  expect(realpathSync(cwd)).toBe(realpathSync(tmpdir()));
  expect(args).toContain("--no-session-persistence");
  expect(args).toContain("--strict-mcp-config");
  expect(flagValue("--tools")).toBe("");
  expect(flagValue("--setting-sources")).toBe("");
  expect(flagValue("--system-prompt")).toBe("Reply briefly.");
  expect(flagValue("--model")).toBe("haiku");
  expect(flagValue("--effort")).toBe("low");
});

test("a rejected prompt reports why", async () => {
  await expect(generateClaudeText({ prompt: "Hi" }, command("reject"))).rejects.toThrow("Unknown model.");
  await expect(generateClaudeText({ prompt: "Hi" }, command("silent"))).rejects.toThrow("before it returned an answer");
  await expect(generateClaudeText({ prompt: "Hi" }, [join(directory, "missing")])).rejects.toThrow("could not start");
});

test("a cancelled prompt stops the process", async () => {
  const controller = new AbortController();
  const answer = generateClaudeText({ prompt: "Hi", signal: controller.signal }, command("hang"));
  const settled = answer.catch((error) => error);
  while (!existsSync(join(directory, "started.json"))) await Bun.sleep(10);
  await Bun.sleep(20);
  controller.abort(new Error("Closed."));
  expect((await settled).message).toBe("Closed.");
  expect(() => process.kill(started().pid, 0)).toThrow();
});
