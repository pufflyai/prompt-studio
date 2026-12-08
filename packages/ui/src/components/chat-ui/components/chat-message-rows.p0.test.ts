import { describe, expect, test } from "bun:test";
import { buildChatMessageRows, buildChatTranscript, getChatStickyRowIndex, hasChatRowGap } from "./chat-message-rows";
import type { SessionMessage } from "./message-types";
import { getToolGroupLabel } from "./tool-invocation-parts";

const message = (id: string, role: SessionMessage["role"] = "assistant"): SessionMessage => ({
  id,
  role,
  parts: [{ type: "text", text: id }],
});

const error = (id: string, detail = "Limit reached"): SessionMessage => ({
  id,
  role: "system",
  parts: [{ type: "error", errorType: "other", message: detail }],
});

describe("chat rendering rows", () => {
  test("gives every response its own row in a long turn", () => {
    const responses = Array.from({ length: 5_000 }, (_, index) => message(`response-${index}`));
    const rows = buildChatMessageRows([], [{ userMessage: message("user", "user"), responses }]);
    expect(rows).toHaveLength(5_001);
    expect(rows[0]).toMatchObject({ type: "user", key: "user", endIndex: 5_000 });
    expect(rows[2_500]).toMatchObject({
      type: "response",
      messageIds: ["response-2499"],
      userIndex: 0,
      showAssistantActions: false,
    });
    expect(rows.at(-1)).toMatchObject({
      messageIds: ["response-4999"],
      showAssistantActions: true,
      isActiveTurn: true,
    });
    expect(getChatStickyRowIndex(rows, 2_500)).toBe(0);
  });

  test("keeps leading responses and each turn's actions and sticky context", () => {
    const rows = buildChatMessageRows(
      [message("leading")],
      [
        { userMessage: message("first", "user"), responses: [message("reply"), message("tool", "tool")] },
        { userMessage: message("second", "user"), responses: [message("last")] },
        { userMessage: message("empty", "user"), responses: [] },
      ],
    );
    expect(rows.map((row) => row.message.id)).toEqual(["leading", "first", "reply", "tool", "second", "last", "empty"]);
    expect(rows[0]).toMatchObject({ userIndex: null, showAssistantActions: true, isActiveTurn: false });
    expect(rows[2]).toMatchObject({ showAssistantActions: false, isActiveTurn: false });
    expect(rows[5]).toMatchObject({ userIndex: 4, showAssistantActions: true, isActiveTurn: false });
    expect(rows[6]).toMatchObject({ endIndex: 6 });
    expect(getChatStickyRowIndex(rows, 0)).toBeNull();
    expect(getChatStickyRowIndex(rows, 3)).toBe(1);
    expect(getChatStickyRowIndex(rows, 4)).toBe(4);
    expect(getChatStickyRowIndex(rows, 6)).toBe(6);
    expect(rows.map((_row, index) => hasChatRowGap(rows, index))).toEqual([
      true,
      false,
      false,
      true,
      false,
      true,
      false,
    ]);
  });

  test("allows a conversation with only leading responses to stream", () => {
    const rows = buildChatMessageRows([message("first"), message("last")], []);
    expect(rows.at(-1)).toMatchObject({ showAssistantActions: true, isActiveTurn: true });
    expect(getChatStickyRowIndex(rows, 1)).toBeNull();
  });

  test("keeps actions hidden before incomplete tools when a turn stops", () => {
    const tool: SessionMessage = {
      id: "tool",
      role: "tool",
      parts: [{ type: "tool", tool: "read", status: "running" }],
    };
    const messages = [message("early"), message("user", "user"), message("update"), tool, message("next", "user")];
    const { rows } = buildChatTranscript(messages, false);

    expect(rows.map((row) => row.message.id)).toEqual(["early", "user", "update", "next"]);
    expect(rows[0]).toMatchObject({ showAssistantActions: true });
    expect(rows[2]).toMatchObject({ showAssistantActions: false });
  });
});

test("counts repeated polling prompts and errors until the conversation moves on", () => {
  const poll = (id: string) => ({ ...message("Check for work", "user"), id });
  const rows = buildChatMessageRows(
    [],
    [
      { userMessage: poll("first"), responses: [error("a"), error("b")] },
      { userMessage: poll("retry"), responses: [error("c"), error("d"), error("changed", "Reset time changed")] },
      { userMessage: poll("success"), responses: [message("Work completed")] },
      { userMessage: poll("later"), responses: [error("e")] },
    ],
  );
  expect(rows.map((row) => row.message.id)).toEqual([
    "first",
    "a",
    "changed",
    "success",
    "Work completed",
    "later",
    "e",
  ]);
  expect(rows[0]).toMatchObject({ messageIds: ["first", "retry"], endIndex: 2 });
  expect(rows[1]).toMatchObject({ messageIds: ["a", "b", "c", "d"], userIndex: 0 });
  expect(rows[6]).toMatchObject({ userIndex: 5, isActiveTurn: true });
});

test("groups repeat prompts only when they display the same sender", () => {
  const poll = (id: string, sender?: SessionMessage["sender"]): SessionMessage => ({
    ...message("Check for work", "user"),
    id,
    sender: sender && { ...sender, requestId: id },
  });
  const agent = { type: "session", id: "watcher-1", name: "Watcher" } as const;
  const otherAgent = { ...agent, id: "watcher-2" };
  const user = { ...otherAgent, type: "user" } as const;
  const renamed = { ...user, name: "Another name" };
  const prompts = [
    poll("first", agent),
    poll("retry", agent),
    poll("second", otherAgent),
    poll("user", user),
    poll("renamed", renamed),
    poll("legacy"),
  ];
  const rows = buildChatMessageRows(
    [],
    prompts.map((userMessage) => ({ userMessage, responses: [] })),
  );
  expect(rows.map((row) => row.messageIds)).toEqual([
    ["first", "retry"],
    ["second"],
    ["user"],
    ["renamed"],
    ["legacy"],
  ]);
});

test("keeps a recurring error separate when another error intervenes", () => {
  const rows = buildChatMessageRows(
    [error("first"), error("duplicate"), error("changed", "Reset time changed"), error("latest")],
    [],
  );
  expect(rows.map((row) => row.messageIds)).toEqual([["first", "duplicate"], ["changed"], ["latest"]]);
});

test("bounds long assistant rows while retaining the original reply for message actions", () => {
  const reply: SessionMessage = {
    ...message("reply"),
    parts: [
      ...Array.from({ length: 200 }, (_, index) => ({
        type: "reasoning" as const,
        text: `Review step ${index + 1}`,
      })),
      { type: "text", text: "The review is complete." },
    ],
  };
  const rows = buildChatMessageRows([], [{ userMessage: message("user", "user"), responses: [reply] }]);
  expect(rows.length).toBeGreaterThan(2);
  const responses = rows.filter((row) => row.type === "response");
  expect(responses.flatMap((row) => row.message.parts.slice(row.partRange?.start, row.partRange?.end))).toEqual(
    reply.parts,
  );
  expect(
    Math.max(...responses.map((row) => row.message.parts.slice(row.partRange?.start, row.partRange?.end).length)),
  ).toBeLessThanOrEqual(4);
  expect(responses.filter((row) => row.showAssistantActions).map((row) => row.message)).toEqual([reply]);
  expect(responses.every((row) => row.userIndex === 0)).toBe(true);
});

test("preserves existing virtual rows when streaming past part boundaries", () => {
  const parts = Array.from({ length: 9 }, (_, index) => ({ type: "text" as const, text: `Part ${index + 1}` }));
  const keys = (count: number) =>
    buildChatMessageRows([{ ...message("reply"), parts: parts.slice(0, count) }], [], true).map((row) => row.key);
  expect(keys(5).slice(0, 1)).toEqual(keys(4));
  expect(keys(9).slice(0, 2)).toEqual(keys(8));
});

test("keeps separate row identities for repeated messages and their continuations", () => {
  const prompt = message("prompt", "user");
  const reply = {
    ...message("reply"),
    parts: Array.from({ length: 5 }, (_, index) => ({ type: "text" as const, text: `Part ${index + 1}` })),
  };
  const firstTurn = [prompt, reply];
  const { rows } = buildChatTranscript([...firstTurn, { ...prompt }, { ...reply }], false);
  const keys = rows.map((row) => row.key);
  expect(keys).toHaveLength(6);
  expect(new Set(keys).size).toBe(keys.length);
  expect(keys.slice(0, 3)).toEqual(buildChatTranscript(firstTurn, false).rows.map((row) => row.key));
  expect(rows.map((row) => row.messageIds)).toEqual([
    ["prompt"],
    ["reply"],
    ["reply"],
    ["prompt"],
    ["reply"],
    ["reply"],
  ]);
});

test("keeps each activity anchor with its own occurrence of a reply", () => {
  const tool = (id: string): SessionMessage => ({
    ...message(id),
    parts: [{ type: "tool", tool: "shell", status: "completed" }],
  });
  const { rows } = buildChatTranscript(
    [tool("first-tool"), message("reply"), tool("second-tool"), message("reply")],
    false,
  );
  expect(rows.map((row) => row.key)).toEqual(["first-tool", "second-tool"]);
});

test("keeps a replayed reply's row identity when recovery inserts a turn and updates metadata", () => {
  const prompt = { ...message("existing-prompt", "user"), createdAt: 8 };
  const saved = { ...message("reply"), createdAt: 10, index: 1 };
  const previous = buildChatTranscript([prompt, saved], false).rows[1];
  const { rows } = buildChatTranscript(
    [message("recovered-prompt", "user"), saved, { ...prompt, createdAt: 9 }, { ...saved, createdAt: 11, index: 3 }],
    false,
  );
  expect(rows[1].key).not.toBe(previous.key);
  expect(rows[3].key).toBe(previous.key);
});

test("does not give a new same-turn copy the existing reply's measurement key", () => {
  const prompt = message("prompt", "user");
  const saved = { ...message("reply"), createdAt: 10 };
  const previous = buildChatTranscript([prompt, saved], false).rows[1];
  const { rows } = buildChatTranscript([prompt, { ...saved }, saved], false);
  expect(rows.slice(1).map((row) => row.key)).not.toContain(previous.key);
  expect(rows[1].key).not.toBe(rows[2].key);
});

test("keeps each continuation with its own reply when an earlier copy grows", () => {
  const first = message("reply");
  const second = { ...message("reply"), parts: Array.from({ length: 5 }, () => message("longer").parts[0]) };
  const before = buildChatTranscript([first, second], false)
    .rows.slice(1)
    .map((row) => row.key);
  const after = buildChatTranscript([{ ...first, parts: second.parts }, second], false).rows.map((row) => row.key);
  expect(after.slice(2)).toEqual(before);
  expect(new Set(after).size).toBe(after.length);
});

test("keeps consecutive tool calls together across virtual row boundaries", () => {
  const tools = Array.from({ length: 10 }, (_, index) => ({
    type: "tool" as const,
    tool: "shell",
    callId: `call-${index}`,
  }));
  const reply: SessionMessage = {
    ...message("reply"),
    parts: [
      { type: "text", text: "I’ll look at the project." },
      ...tools,
      { type: "text", text: "Here’s what I found." },
    ],
  };
  const rows = buildChatMessageRows([], [{ userMessage: message("user", "user"), responses: [reply] }]);
  const responses = rows.filter((row) => row.type === "response");
  const slices = responses.map((row) => row.message.parts.slice(row.partRange?.start, row.partRange?.end));
  expect(slices[0].filter((part) => part.type === "tool")).toEqual(tools);
  expect(slices[1]).toEqual([reply.parts.at(-1)!]);
  expect(responses[1].showAssistantActions).toBe(true);
});

test("describes completed commands and mixed tool activity as a group", () => {
  const command = { type: "tool", tool: "shell", status: "completed" } as const;
  expect(getToolGroupLabel([command, command])).toBe("Ran 2 commands");
  expect(getToolGroupLabel([command, { type: "tool", tool: "clock.sleep", status: "pending" }])).toBe(
    "Running 2 tools…",
  );
});
