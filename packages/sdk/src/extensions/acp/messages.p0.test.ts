import { expect, test } from "bun:test";
import type { HarnessContext } from "pst-api-contracts/extension-kernel";
import { createAcpHarness } from "./client";
import { createAcpMessages } from "./messages";

test("replay preserves message boundaries, stable IDs and bounded tool results", () => {
  const replay = () => {
    const stream = createAcpMessages();
    stream.append({ sessionUpdate: "user_message_chunk", content: { type: "text", text: "hello" } });
    for (const [messageId, text] of [
      ["a", "A"],
      ["a", "."],
      ["b", "B"],
    ])
      stream.append({ sessionUpdate: "agent_message_chunk", messageId, content: { type: "text", text } });
    stream.append({
      sessionUpdate: "tool_call",
      title: "output",
      toolCallId: "tool-1",
      status: "completed",
      rawOutput: "x".repeat(1024 * 1024),
    });
    stream.append({ sessionUpdate: "tool_call_update", toolCallId: "tool-1", status: "completed" });
    return stream.history().messages;
  };
  const messages = replay();
  expect(messages.map((m) => m.id)).toEqual(replay().map((m) => m.id));
  expect(messages.map((m) => m.parts[0])).toEqual(["hello", "A.", "B"].map((text) => ({ type: "text", text })));
  const result = messages[2]?.parts.at(-1);
  expect(result?.type === "tool" && result.state?.resultSummary?.originalBytes).toBeGreaterThan(1000000);
  expect(JSON.stringify(messages).length).toBeLessThan(270000);
});

test("recovery keeps consecutive ACP message IDs and text separate", () => {
  const messages = ["a", "b"].map((id) => ({
    id,
    role: "assistant" as const,
    parts: [{ type: "text" as const, text: id }],
  }));
  const harness = createAcpHarness(["fixture"]);
  expect(
    harness.recoverMessages({} as HarnessContext, { knownMessages: messages, nativeMessages: messages }),
  ).toMatchObject({ kind: "recovered", messages });
});

test("ACP preserves a reply that repeats a word in the request", () => {
  const prompt = { id: "p", role: "user" as const, parts: [{ type: "text" as const, text: "Repeat OK" }] };
  const reply = { id: "a", role: "assistant" as const, parts: [{ type: "text" as const, text: "OK" }] };
  const harness = createAcpHarness(["fixture"]);
  expect(
    harness.recoverMessages({} as HarnessContext, { knownMessages: [prompt], nativeMessages: [prompt, reply] }),
  ).toMatchObject({ kind: "recovered", messages: [prompt, reply] });
});
