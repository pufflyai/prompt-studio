import { expect, test } from "bun:test";
import { buildChatTranscript } from "./chat-message-rows";
import { advanceChatUnreadMarker } from "./chat-unread-marker";
import type { SessionMessage } from "./message-types";

const text = (id: string): SessionMessage => ({ id, role: "assistant", parts: [{ type: "text", text: id }] });
const advance = (
  previous: Parameters<typeof advanceChatUnreadMarker>[0],
  messages: SessionMessage[],
  caughtUp: boolean,
  streaming = false,
) => advanceChatUnreadMarker(previous, messages, buildChatTranscript(messages, streaming).rows, caughtUp);

test("marks the earliest new row while the reader is away and clears the marker on catch-up", () => {
  const messages = [text("first"), text("history")];
  const opening = advance({}, messages, false);
  expect(opening.newRowKey).toBeUndefined();
  messages.push(text("reply"));
  const firstArrival = advance(opening, messages, false);
  expect(firstArrival.newRowKey).toBe("reply");
  messages.push(text("another reply"));
  const secondArrival = advance(firstArrival, messages, false);
  expect(secondArrival.newRowKey).toBe("reply");
  expect(advance(secondArrival, messages, true).newRowKey).toBeUndefined();
  expect(
    advance(
      secondArrival,
      messages.filter((message) => message.id !== "reply"),
      false,
    ).newRowKey,
  ).toBe("another reply");
});

test("rows arriving at the bottom and replacement history do not create a marker", () => {
  const history = text("history");
  const opening = advance({}, [history], true);
  expect(advance(opening, [history, text("followed")], true).newRowKey).toBeUndefined();
  expect(advance(opening, [text("other"), text("replacement")], false).newRowKey).toBeUndefined();
});

test("marks arrivals when visible reasoning disappears or merges into a reply", () => {
  const history: SessionMessage = { ...text("prompt"), role: "user" };
  const reasoning: SessionMessage = {
    id: "reasoning",
    role: "assistant",
    parts: [{ type: "reasoning", text: "Planning" }],
  };
  const messages = [history, reasoning];
  const opening = advance({}, messages, true, true);
  expect(advance(opening, [...messages, text("reply")], false, true).newRowKey).toBe(
    buildChatTranscript(messages, true).rows[1].key,
  );
  const command: SessionMessage = {
    id: "command",
    role: "assistant",
    parts: [{ type: "tool", tool: "shell", status: "completed" }],
  };
  const withCommand = [...messages, command];
  expect(advance(opening, withCommand, false).newRowKey).toBe(buildChatTranscript(withCommand, false).rows[1].key);
});

test("marks a new continuation of an already-read response while the reader is away", () => {
  const parts: SessionMessage["parts"] = [1, 2, 3, 4].map((index) => ({ type: "text", text: `Part ${index}` }));
  const reply: SessionMessage = { id: "reply", role: "assistant", parts };
  const read = advance({}, [reply], true, true);
  expect(
    advance(read, [{ ...reply, parts: [{ type: "text", text: "Updated first part" }, ...parts.slice(1)] }], false, true)
      .newRowKey,
  ).toBeUndefined();
  const next = { ...reply, parts: [...parts, { type: "text" as const, text: "Part 5" }] };
  expect(advance(read, [next], false, true).newRowKey).toBe("chat-continuation:reply:4");
});
