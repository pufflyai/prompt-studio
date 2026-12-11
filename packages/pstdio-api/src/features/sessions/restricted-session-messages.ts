import { boundedCheckpointMessages } from "./bounded-session-checkpoint";
import type { SessionsRouteDeps } from "./deps";

// Read the existing authoritative checkpoint through fixed allocation/scan limits.
// Never ask the native provider for a whole transcript or create another cache.
export async function boundedRequestText(
  deps: Pick<SessionsRouteDeps, "sessionService" | "fileService">,
  input: {
    sessionId: string;
    requestId: string;
    assistantMessageIds: string[];
    maxBytes: number;
    includeUser: boolean;
  },
) {
  const selected = new Set(input.assistantMessageIds);
  const found = new Set<string>();
  const messages: { id: string; text: string }[] = [];
  for await (const message of boundedCheckpointMessages(deps, input.sessionId)) {
    const assistant = message.role === "assistant" && selected.has(message.id);
    const user = input.includeUser && message.role === "user" && message.sender?.requestId === input.requestId;
    if (!assistant && !user) continue;
    if (assistant) found.add(message.id);
    const text = message.parts
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n");
    messages.push({ id: message.id, text });
    if (messages.length > 256 || Buffer.byteLength(JSON.stringify(messages)) > input.maxBytes)
      throw new Error("restricted_source_limit");
  }
  if (selected.size !== found.size || !messages.length) throw new Error("restricted_source_unavailable");
  return messages;
}
