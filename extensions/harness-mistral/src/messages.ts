import type { SessionNotification } from "@agentclientprotocol/sdk";
import type { HarnessEventSink, SessionMessage, ToolPart } from "@pstdio/sdk/extensions";

export const createTranscript = (events?: HarnessEventSink, offset = 0) => {
  const messages: SessionMessage[] = [];
  const indices = new Map<string, number>();
  const publish = (message: SessionMessage) => {
    const existing = indices.get(message.id);
    const index = existing ?? messages.length;
    indices.set(message.id, index);
    messages[index] = message;
    events?.push({
      op: existing === undefined ? "add" : "replace",
      path: `/messages/${offset + index}`,
      value: message,
    });
  };
  const publishTool = (
    entry: Extract<SessionNotification["update"], { sessionUpdate: "tool_call" | "tool_call_update" }>,
  ) => {
    const id = `tool-${entry.toolCallId}`;
    const old = messages[indices.get(id) ?? -1]?.parts[0] as ToolPart | undefined;
    const status = entry.status === "in_progress" ? "running" : entry.status;
    // ACP sends incremental output until Vibe returns an authoritative result.
    let output = old?.state?.output;
    if (entry.rawOutput != null) output = entry.rawOutput;
    else if (entry.content?.length) output = [...(Array.isArray(output) ? output : []), ...entry.content];
    const tool: ToolPart = {
      type: "tool",
      tool: entry.title ?? old?.tool ?? entry.kind ?? "Tool",
      callId: entry.toolCallId,
      status: status ?? old?.status ?? "pending",
      state: {
        input: entry.rawInput ?? old?.state?.input,
        output,
      },
    };
    publish({ id, role: "assistant", parts: [tool] });
  };
  const update = (entry: SessionNotification["update"]) => {
    switch (entry.sessionUpdate) {
      case "user_message_chunk":
      case "agent_message_chunk":
      case "agent_thought_chunk": {
        if (entry.content.type !== "text" || !entry.content.text) return;
        const role = entry.sessionUpdate === "user_message_chunk" ? "user" : "assistant";
        const type = entry.sessionUpdate === "agent_thought_chunk" ? "reasoning" : "text";
        const id = entry.messageId ?? crypto.randomUUID();
        const previous = messages[indices.get(id) ?? -1];
        const parts = previous?.parts.slice() ?? [];
        const last = parts.at(-1);
        if (last?.type === type) parts[parts.length - 1] = { type, text: last.text + entry.content.text };
        else parts.push({ type, text: entry.content.text });
        publish({ id, role, parts });
        break;
      }
      case "tool_call":
      case "tool_call_update": {
        publishTool(entry);
      }
    }
  };
  return { publish, update, messages };
};
