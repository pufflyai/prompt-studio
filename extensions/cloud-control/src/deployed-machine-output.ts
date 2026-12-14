import type { ConversationMessage, LogChunk } from "@pstdio/pocketcoder-sdk";
import { deployedItems, getDeployed, usesCloudAccount, type WorkspaceAccess } from "./deployed-controller";
import { createLogTail } from "./log-tail";
import { machinePath } from "./machines";

type Message = Omit<ConversationMessage, "seq">;
type OutputMessage = Pick<Message, "role" | "occurred_at" | "parts">;
const outputLimit = 64 * 1024;

function createTestOutput() {
  const output = createLogTail(outputLimit);
  let hasSection = false;
  return {
    append({ role, occurred_at, parts }: OutputMessage) {
      if (role === "user") return;
      for (const part of parts ?? []) {
        if (part.type !== "tool" || !part.output_text) continue;
        if (hasSection) output.append("\n\n");
        output.append(`[${occurred_at}] ${part.name} (${part.status})\n`);
        output.append(part.output_text);
        hasSection = true;
      }
    },
    read: output.read,
  };
}

export async function readTestOutput(connections: WorkspaceAccess, machineId: string, logs?: Promise<string>) {
  if (usesCloudAccount(connections)) {
    const machine = await getDeployed<{ metadata?: Record<string, string> }>(connections, machinePath(machineId));
    if (["remote-testing", "pstdio-preview"].includes(machine.metadata?.purpose ?? ""))
      return logs ?? readWorkspaceLogs(connections, machineId);
  }
  const path = `${machinePath(machineId)}/conversation`;
  const { turns } = await getDeployed<{ turns: { messages: Message[] }[] }>(connections, `${path}/open`);
  const output = createTestOutput();
  const liveIds = new Set<string>();
  for (const turn of turns) for (const message of turn.messages) liveIds.add(message.message_id);
  // A turn may finish between these reads. Use the stored output if it already committed.
  for await (const message of deployedItems<ConversationMessage>(connections, path)) {
    liveIds.delete(message.message_id);
    output.append(message);
  }
  for (const turn of turns)
    for (const message of turn.messages) if (liveIds.has(message.message_id)) output.append(message);
  return output.read();
}

export async function readWorkspaceLogs(connections: WorkspaceAccess, machineId: string) {
  const output = createLogTail(outputLimit);
  for await (const chunk of deployedItems<LogChunk>(connections, `${machinePath(machineId)}/logs`))
    output.append(chunk.content);
  return output.read();
}
