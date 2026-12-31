import type { ContentBlock, SessionUpdate, ToolCallUpdate } from "@agentclientprotocol/sdk";
import { type HarnessEventSink, normalizeMessageResults, type SessionMessage, type ToolPart } from "pst-api-contracts";

const toolPart = (update: ToolCallUpdate, previous?: ToolPart): ToolPart => {
  const status = update.status === "in_progress" ? "running" : (update.status ?? previous?.status ?? "pending");
  return {
    type: "tool",
    tool: update.title || update.name || previous?.tool || update.kind || "Tool",
    callId: update.toolCallId,
    status,
    state: {
      status,
      input: update.rawInput ?? previous?.state?.input,
      output: update.rawOutput ?? update.content ?? previous?.state?.output,
      resultSummary: update.rawOutput == null && update.content == null ? previous?.state?.resultSummary : undefined,
    },
  };
};

const appendContent = (current: SessionMessage, content: ContentBlock, type: "text" | "reasoning") => {
  const parts = [...current.parts];
  const previous = parts.at(-1);

  if (content.type === "text") {
    if (previous?.type === type) parts[parts.length - 1] = { type, text: previous.text + content.text };
    else parts.push({ type, text: content.text });
  } else if (content.type === "resource_link") parts.push({ type: "text", text: `${content.name} (${content.uri})` });
  else if (content.type === "resource" && "text" in content.resource)
    parts.push({ type: "text", text: content.resource.text });
  else parts.push({ type: "text", text: `[${content.type}]` });
  return parts;
};

// The same reducer handles a history replay and live chunks. Live patches start after the host's checkpoint.
export const createAcpMessages = (sink?: HarnessEventSink, offset = sink?.getMessages().length ?? 0) => {
  const messages: SessionMessage[] = [];
  const tools = new Map<string, { index: number; part: number }>();
  let title: string | undefined;
  const write = (index: number, message: SessionMessage) => {
    const op = messages[index] ? "replace" : "add";
    const bounded = normalizeMessageResults(message);
    messages[index] = bounded;
    sink?.push({ op, path: `/messages/${index + offset}`, value: bounded });
  };
  const next = (role: SessionMessage["role"], id?: string | null): SessionMessage => ({
    id: id ?? `acp-${role}-${offset + messages.length}`,
    role,
    parts: [],
    index: offset + messages.length,
  });
  const appendTool = (update: ToolCallUpdate) => {
    const location = tools.get(update.toolCallId);
    if (location) {
      const message = messages[location.index];
      const parts = [...message.parts];
      const previous = parts[location.part];
      if (previous.type === "tool") parts[location.part] = toolPart(update, previous);
      write(location.index, { ...message, parts });
    } else {
      const last = messages.at(-1);
      const current = last?.role === "assistant" ? last : next("assistant");
      const index = current === last ? messages.length - 1 : messages.length;
      tools.set(update.toolCallId, { index, part: current.parts.length });
      write(index, { ...current, parts: [...current.parts, toolPart(update)] });
    }
  };
  const append = (update: SessionUpdate) => {
    switch (update.sessionUpdate) {
      case "session_info_update":
        title = update.title ?? title;
        break;
      case "user_message_chunk":
      case "agent_message_chunk":
      case "agent_thought_chunk": {
        const role = update.sessionUpdate === "user_message_chunk" ? "user" : "assistant";
        const type = update.sessionUpdate === "agent_thought_chunk" ? "reasoning" : "text";
        const last = messages.at(-1);
        const messageId = update.messageId;
        const current = last?.role === role && (!messageId || last.id === messageId) ? last : next(role, messageId);
        const parts = appendContent(current, update.content, type);
        write(current === last ? messages.length - 1 : messages.length, { ...current, parts });
        break;
      }
      case "tool_call":
      case "tool_call_update": {
        appendTool(update);
      }
    }
  };
  return { append, history: () => ({ messages, title }) };
};
