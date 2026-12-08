import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { JsonPatch, SessionMessage } from "@pstdio/sdk/extensions";
import { parseHermesRecord } from "./stream";
import { startHermesTurn } from "./turn";

const fake = join(import.meta.dir, "../fixtures/fake-hermes.ts");

const sink = () => {
  const messages: SessionMessage[] = [];
  return {
    messages,
    events: {
      getMessages: () => messages,
      push(patch: JsonPatch) {
        const index = Number(patch.path.split("/").at(-1));
        if (patch.op === "remove") messages.splice(index, 1);
        else if (patch.op === "add") messages.splice(index, 0, patch.value as SessionMessage);
        else messages[index] = patch.value as SessionMessage;
      },
    },
  };
};

test("a Hermes stream-json turn becomes a conversation and resumes its native session", async () => {
  const root = await mkdtemp(join(tmpdir(), "hermes-turn-"));
  try {
    const log = join(root, "args.jsonl");
    const options = { command: [process.execPath, fake], env: { FAKE_HERMES_LOG: log }, profile: "pstdio-p1" };
    const first = sink();
    const turn = startHermesTurn(
      { prompt: "Plan the week", sessionId: "host", cwd: root, events: first.events },
      options,
    );
    const session = await turn.session;
    expect(await turn.done).toEqual({ status: "completed" });
    expect(session.agentSessionId).toBe("pstdio-host");
    expect(first.messages.map(({ role }) => role)).toEqual(["user", "assistant"]);
    const parts = first.messages[1]!.parts;
    expect(parts[0]).toMatchObject({ type: "text", text: "Hermes (pstdio-p1) received: Plan the week" });
    expect(parts[1]).toMatchObject({ type: "tool", tool: "terminal", callId: "call_1", status: "completed" });
    expect(parts[2]).toMatchObject({ type: "text", text: "\n\nNothing to dispatch right now." });
    expect(parts.at(-1)).toMatchObject({ type: "token_usage", inputTokens: 1200, outputTokens: 48 });

    const second = startHermesTurn(
      {
        prompt: "Continue",
        sessionId: "host",
        cwd: root,
        events: first.events,
        agentSessionId: session.agentSessionId,
      },
      options,
    );
    expect(await second.done).toEqual({ status: "completed" });
    expect(first.messages.map(({ id }) => id)).toEqual(["hermes-0", "hermes-1", "hermes-2", "hermes-3"]);
    const calls = (await readFile(log, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as string[]);
    expect(calls[0]).toEqual([
      "-p",
      "pstdio-p1",
      "chat",
      "-c",
      "pstdio-host",
      "--create-if-missing",
      "-q",
      "Plan the week",
      "--format",
      "stream-json",
    ]);
    expect(calls[1]).toEqual(expect.arrayContaining(["-c", "pstdio-host", "-q", "Continue"]));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("an interrupted Hermes turn (exit 130) is cancelled", async () => {
  const conversation = sink();
  const turn = startHermesTurn(
    { prompt: "WAIT for me", sessionId: "host", events: conversation.events },
    { command: [process.execPath, fake], profile: "pstdio" },
  );
  await turn.session;
  await turn.stop();
  expect(await turn.done).toEqual({ status: "cancelled" });
});

test("stream-json records follow Hermes 0.23.4", () => {
  expect(parseHermesRecord({ type: "system", subtype: "init", model: "", session_id: "" })).toEqual({
    type: "system",
    sessionId: undefined,
    model: "",
  });
  expect(parseHermesRecord({ type: "text", text: "Z" })).toEqual({ type: "text", text: "Z", delta: true });
  expect(parseHermesRecord({ type: "tool_use", name: "terminal", tool_call_id: "c1", input: {} })).toMatchObject({
    id: "c1",
  });
  expect(parseHermesRecord({ type: "tool_result", tool_call_id: "c1", output: "ok" })).toMatchObject({ id: "c1" });
  expect(parseHermesRecord({ type: "result", sessionId: "s", exitCode: 1, usage: { input_tokens: 3 } })).toMatchObject({
    type: "result",
    exitCode: 1,
    tokens: { input: 3 },
  });
  expect(parseHermesRecord({ type: "banner" })).toBeUndefined();
});
