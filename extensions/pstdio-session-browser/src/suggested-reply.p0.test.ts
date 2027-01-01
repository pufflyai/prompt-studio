import { expect, test } from "bun:test";
import type { SessionMessage } from "@pstdio/sdk/extensions";
import { cleanReply, replyRequest } from "./suggested-reply";
import { querySuggestionSettings, saveSuggestionSetting } from "./suggestion-settings";
import { watchConversation } from "./watch";
import { createWatchObservationFixture } from "./watch-observation.test-fixture";

const message = (id: string, role: "user" | "assistant", text: string) =>
  ({ id, role, parts: [{ type: "text", text }] }) as SessionMessage;
const asked = message("u1", "user", "Fix the login bug");
const answered = message("a1", "assistant", "Fixed. Should I open a pull request?");
// Codex and Claude Code record token usage as a system message after the reply.
const usage: SessionMessage = {
  id: "a1-usage",
  role: "system",
  parts: [{ type: "token_usage", inputTokens: 10, outputTokens: 5 }],
};
const model = { harnessId: "claude-code", model: "haiku" };

type Fixture = ReturnType<typeof createWatchObservationFixture>;
type Generate = (input: { harness: unknown; prompt: string }) => Promise<{ text: string }>;

const suggestedReply = (frame: Fixture["frames"][number]) =>
  "snapshot" in frame ? (frame.snapshot as { suggestedReply?: unknown }).suggestedReply : undefined;

const setUp = async (id: string, generateText: Generate, settings: Record<string, unknown> = {}) => {
  const f = createWatchObservationFixture();
  Object.assign(f.ctx.sessions, { generateText });
  const saved = { "suggestedReplies.enabled": true, "suggestedReplies.harness": model, ...settings };
  for (const [key, value] of Object.entries(saved)) await f.ctx.settings.set(key, value);
  const connected = Promise.withResolvers<Parameters<Fixture["state"]["stream"]>[0]>();
  const wait = f.state.stream;
  f.state.stream = async (onEvent, signal) => {
    await onEvent({ event: "ready", data: { observation: { remote: false, harnessId: "agent" } } } as never);
    connected.resolve(onEvent);
    await wait(onEvent, signal);
  };
  const watching = watchConversation(f.ctx, { type: "session", id }, undefined, { supportsSuggestedReply: true });
  const send = await connected.promise;
  await f.connected;
  return {
    f,
    status: (status: string) =>
      send({ event: "patch", data: { op: "replace", path: "/session_status", value: { status, startedAt: null } } }),
    messages: (value: SessionMessage[]) =>
      send({ event: "patch", data: { op: "replace", path: "/messages", value } } as never),
    suggestion: () => {
      const next = Promise.withResolvers<unknown>();
      f.state.wrote = (frame) => {
        const reply = suggestedReply(frame);
        if (reply !== undefined) next.resolve(reply);
      };
      return next.promise;
    },
    close: async () => {
      f.controller.abort();
      await watching;
    },
  };
};

test("a finished agent message gets one suggested reply from the chosen model", async () => {
  const calls: { harness: unknown; prompt: string }[] = [];
  const chat = await setUp("finished", async (input) => {
    calls.push(input);
    return { text: '"Yes, please open it."' };
  });
  try {
    await chat.status("in_progress");
    await chat.messages([asked, answered, usage]);
    await Bun.sleep(400);
    expect(calls).toHaveLength(0);

    const next = chat.suggestion();
    await chat.status("completed");
    expect(await next).toEqual({ messageId: "a1", text: "Yes, please open it." });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.harness).toEqual(model);
    expect(calls[0]!.prompt).toContain("Fix the login bug");
    expect(calls[0]!.prompt).toContain("Should I open a pull request?");
    // Small models obey the quoted message unless the task comes last.
    expect(calls[0]!.prompt.trim().endsWith("</agent>")).toBe(false);

    // The same finished message never costs a second call.
    await chat.status("completed");
    await Bun.sleep(400);
    expect(calls).toHaveLength(1);
  } finally {
    await chat.close();
  }
});

test("a suggestion that arrives after the conversation moved on is dropped", async () => {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const chat = await setUp("moved-on", async () => {
    started.resolve();
    await release.promise;
    return { text: "Too late" };
  });
  try {
    await chat.messages([asked, answered]);
    await chat.status("completed");
    await started.promise;
    await chat.status("in_progress");
    release.resolve();
    await Bun.sleep(50);
    expect(chat.f.frames.map(suggestedReply).filter(Boolean)).toEqual([]);
  } finally {
    await chat.close();
  }
});

test("a failed suggestion leaves the chat working, is not retried and is explained in Settings", async () => {
  let calls = 0;
  const chat = await setUp("failed", async () => {
    calls++;
    throw new Error("Model not available.");
  });
  try {
    await chat.messages([asked, answered]);
    await chat.status("completed");
    await Bun.sleep(400);
    await chat.status("completed");
    await Bun.sleep(400);
    expect(calls).toBe(1);
    const control = (await querySuggestionSettings(chat.f.ctx)).params![1]!;
    expect(control.description).toContain("Model not available.");

    // Choosing another model clears the old failure.
    await saveSuggestionSetting(chat.f.ctx, { controlId: "suggestedReplies.harness", value: { harnessId: "codex" } });
    const updated = (await querySuggestionSettings(chat.f.ctx)).params![1]!;
    expect(updated.description).not.toContain("Model not available.");
  } finally {
    await chat.close();
  }
});

for (const [name, settings] of [
  ["off", { "suggestedReplies.enabled": false }],
  ["without a model", { "suggestedReplies.harness": { harnessId: "" } }],
] as const)
  test(`no model is called while suggestions are ${name}`, async () => {
    let calls = 0;
    const generate = async () => {
      calls++;
      return { text: "No" };
    };
    const chat = await setUp(`disabled-${name}`, generate, settings);
    try {
      await chat.messages([asked, answered]);
      await chat.status("completed");
      await Bun.sleep(400);
      expect(calls).toBe(0);
    } finally {
      await chat.close();
    }
  });

test("only a finished agent message with text is answered", () => {
  const failed = { ...answered, parts: [...answered.parts, { type: "error", message: "Usage limit reached" }] };
  expect(replyRequest([])).toBeUndefined();
  expect(replyRequest([asked])).toBeUndefined();
  expect(replyRequest([asked, failed as SessionMessage])).toBeUndefined();
  const systemError = { ...usage, parts: [{ type: "error", message: "Usage limit reached" }] };
  expect(replyRequest([asked, answered, systemError as SessionMessage])).toBeUndefined();
  // Only the current turn counts, even when its final message holds no text.
  const tools = { ...answered, id: "a2", parts: [] };
  expect(replyRequest([asked, answered, message("u2", "user", "Go"), tools])).toBeUndefined();
  expect(replyRequest([asked, answered, tools])).toMatchObject({ messageId: "a2" });
});

test("a suggestion is a short plain reply or nothing", () => {
  expect(cleanReply(" Yes, go ahead.\n")).toBe("Yes, go ahead.");
  expect(cleanReply("NONE")).toBeUndefined();
  expect(cleanReply("  ")).toBeUndefined();
  expect(cleanReply("x".repeat(1_001))).toBeUndefined();
});

test("a suggestion resolves the saved profile again for each turn", async () => {
  const calls: unknown[] = [];
  const chat = await setUp(
    "named",
    async ({ harness }) => {
      calls.push(harness);
      return { text: "Yes" };
    },
    { "suggestedReplies.harness": { profileId: "light" } },
  );
  let current = model;
  Object.assign(chat.f.ctx.commands, {
    discover: async () => [{ extensionId: "pstdio.agent-profiles", command: { extensionId: "pstdio.agent-profiles" } }],
    execute: async () => ({
      ok: true,
      value: { status: "ready", profile: { name: "Light", supportsTextGeneration: true }, harness: current },
    }),
  });
  try {
    for (const id of ["one", "two"]) {
      const next = chat.suggestion();
      await chat.messages([asked, { ...answered, id }]);
      await chat.status("completed");
      await next;
      current = { ...model, model: "new" };
    }
    expect(calls).toEqual([model, current]);
  } finally {
    await chat.close();
  }
});
