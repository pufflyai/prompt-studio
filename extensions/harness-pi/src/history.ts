import { readFile } from "node:fs/promises";
import type { HarnessRecoveryInput, SessionMessage } from "@pstdio/sdk/extensions";
import { submittedPrompt } from "@pstdio/sdk/extensions";
import { normalizePiMessages, type PiMessage } from "./messages";

interface PiEntry {
  type: string;
  id: string;
  parentId?: string | null;
  message?: PiMessage;
  content?: PiMessage["content"];
  timestamp?: string;
  display?: boolean;
}

export const piEntryMessage = (entry: PiEntry) => {
  if (entry.type === "message") return entry.message;
  if (entry.type === "custom_message")
    return {
      role: "custom",
      content: entry.content,
      timestamp: Date.parse(entry.timestamp ?? ""),
      display: entry.display,
    } satisfies PiMessage;
};

// Pi's RPC get_messages is model context, which drops old turns after compaction.
// Its append-only session tree retains the full conversation on the active branch.
export const readPiHistory = async (path: string) => {
  const content = await readFile(path, "utf8");
  const lines = content.split("\n");
  const entries = new Map<string, PiEntry>();
  let leaf: string | undefined;
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    let entry: PiEntry;
    try {
      entry = JSON.parse(line) as PiEntry;
    } catch (error) {
      // A live Pi process can be appending the final record while history is read.
      if (index === lines.length - 1) break;
      throw error;
    }
    if (entry.type === "session") continue;
    entries.set(entry.id, entry);
    leaf = entry.id;
  }
  const branch: PiMessage[] = [];
  while (leaf) {
    const entry = entries.get(leaf);
    if (!entry) throw new Error("Pi session history has a missing parent entry.");
    const message = piEntryMessage(entry);
    if (message) branch.push(message);
    leaf = entry.parentId ?? undefined;
  }
  return normalizePiMessages(branch.reverse());
};

const positional = /^pi-\d+$/;

// Pi cannot store a host id on input. Steered input keeps the delivery id the host saved, matched by
// prompt text in order, so recovery still finds the delivery. Prompts keep their positional ids.
export const withSteeredIdentities = (input: HarnessRecoveryInput) => {
  const known = new Map<string, SessionMessage[]>();
  for (const message of input.knownMessages) {
    if (message.role !== "user") continue;
    const key = submittedPrompt(message);
    known.set(key, [...(known.get(key) ?? []), message]);
  }
  const nativeMessages = input.nativeMessages.map((message) => {
    if (message.role !== "user") return message;
    const match = known.get(submittedPrompt(message))?.shift();
    return match && !positional.test(match.id) && positional.test(message.id) ? { ...message, id: match.id } : message;
  });
  return { ...input, nativeMessages };
};
