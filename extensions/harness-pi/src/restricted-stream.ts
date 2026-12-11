import type { HarnessExit, HarnessStartInput } from "@pstdio/sdk/extensions";
import { publishConversationChanges } from "@pstdio/sdk/extensions";
import { normalizePiMessages, type PiMessage } from "./messages";
import type { startPiProcess } from "./process";

async function* records(stdout: AsyncIterable<Buffer>, maximum: number) {
  let pending = Buffer.alloc(0);
  for await (const chunk of stdout) {
    pending = Buffer.concat([pending, chunk]);
    let end = pending.indexOf(10);
    while (end !== -1) {
      if (end > maximum) throw new Error("restricted_output_limit");
      const line = pending.subarray(0, end).toString();
      pending = pending.subarray(end + 1);
      if (line.trim()) yield JSON.parse(line) as Record<string, unknown>;
      end = pending.indexOf(10);
    }
    if (pending.length > maximum) throw new Error("restricted_output_limit");
  }
  if (pending.length) throw new Error("restricted_protocol_incomplete");
}

const publish = (input: HarnessStartInput, native: PiMessage[], maximum: number) => {
  const messages = normalizePiMessages(native);
  let bytes = 0;
  for (const message of messages)
    for (const part of message.parts) {
      if (part.type === "tool" || part.type === "file" || part.type === "reasoning" || part.type === "error")
        throw new Error("restricted_provider_output_denied");
      if (message.role === "assistant" && part.type === "text") bytes += Buffer.byteLength(part.text);
    }
  if (bytes > maximum) throw new Error("restricted_output_limit");
  publishConversationChanges(input.events, messages);
};

export const readRestrictedTurn = async (
  child: ReturnType<typeof startPiProcess>,
  input: HarnessStartInput,
  stopped: () => boolean,
  maximum: number,
) => {
  const cancelled = () => stopped() || input.signal?.aborted;
  const native: PiMessage[] = [];
  let current = -1;
  try {
    child.child.stdin.write(`${JSON.stringify({ id: input.sessionId, type: "prompt", message: input.prompt })}\n`);
    const recordLimit = Math.max(64 * 1024, Buffer.byteLength(JSON.stringify(input.prompt)) + 16 * 1024);
    for await (const record of records(child.child.stdout, recordLimit)) {
      if (record.type === "response" && record.success === false) throw new Error("restricted_provider_failed");
      if (record.type === "message_start") {
        current = native.length;
        native.push(record.message as PiMessage);
      } else if ((record.type === "message_update" || record.type === "message_end") && record.message)
        native[current] = record.message as PiMessage;
      if (current >= 0) publish(input, native, maximum);
      if (record.type === "agent_end") {
        return { status: cancelled() ? "cancelled" : "completed" } satisfies HarnessExit;
      }
    }
  } catch {
    // Native diagnostics can contain provider credentials; the host receives only neutral status.
  }
  return { status: cancelled() ? "cancelled" : "failed" } satisfies HarnessExit;
};
