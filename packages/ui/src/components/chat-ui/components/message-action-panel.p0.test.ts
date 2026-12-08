import { describe, expect, it } from "bun:test";
import { getMessageCopyText } from "./message-action-panel";
import { formatExactMessageTimestamp, getMessageTimestampLabel } from "./message-timestamp";
import type { SessionMessage } from "./message-types";

describe("message action panel", () => {
  it("copies visible assistant message text", () => {
    const message: SessionMessage = {
      id: "assistant-copy",
      role: "assistant",
      parts: [
        { type: "reasoning", text: "Need to inspect the call site." },
        { type: "text", text: "Updated the chat panel." },
        { type: "tool", tool: "bash" },
      ],
    };

    expect(getMessageCopyText(message)).toBe("Updated the chat panel.");
  });

  it("does not treat reasoning-only messages as content", () => {
    const message: SessionMessage = {
      id: "assistant-thinking",
      role: "assistant",
      parts: [{ type: "reasoning", text: "Need to inspect the call site." }],
    };

    expect(getMessageCopyText(message)).toBe("");
  });

  it("labels a message that could not be sent instead of showing its time", () => {
    const message: SessionMessage = {
      id: "unsent",
      role: "user",
      parts: [{ type: "text", text: "Summarize the open tickets." }],
      createdAt: Date.UTC(2026, 0, 1, 9, 31),
      delivery: "unsent",
    };

    expect(getMessageTimestampLabel(message, Date.UTC(2026, 0, 1, 9, 41))).toBe("Not sent");
  });

  it("formats message timestamps when present", () => {
    const message: SessionMessage = {
      id: "assistant-timestamp",
      role: "assistant",
      createdAt: Date.UTC(2026, 4, 10, 14, 35),
      parts: [{ type: "text", text: "Timestamped response." }],
    };

    expect(getMessageTimestampLabel(message, Date.UTC(2026, 4, 10, 14, 35, 40))).toBe("Just now");
    expect(getMessageTimestampLabel(message, Date.UTC(2026, 4, 10, 14, 45))).toBe("10 min ago");
    expect(formatExactMessageTimestamp(message.createdAt!, "en-US", "UTC")).toMatch(/May 10, 2026.*2:35:00 PM UTC/);
  });
});
