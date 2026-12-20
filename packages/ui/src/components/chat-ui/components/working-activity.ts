import { createContext } from "react";
import { getInputObject, getOutputObject, getOutputText } from "../tool-rendering/shared";
import { getToolDescription } from "../tool-rendering/tool-description";
import type { ChatMessageRow } from "./chat-message-rows";
import { type ChatMessagePart, getToolPartStatus, type SessionMessage } from "./message-types";

import { isRunningTool, isTimelineToolPart } from "./tool-invocation-parts";

const isAgentOutput = (part: ChatMessagePart) =>
  part.type === "tool" || part.type === "reasoning" || (part.type === "text" && part.text.trim().length > 0);

// Unsent input and input the agent has not read yet leave the current turn running.
const isTurnBoundary = (message: SessionMessage) => message.role === "user" && !message.delivery;

const activeTurnMessages = (messages: readonly SessionMessage[]) =>
  messages.slice(messages.findLastIndex(isTurnBoundary) + 1);

const sameOutput = (before: ChatMessagePart | undefined, after: ChatMessagePart) => {
  if (before === after) return true;
  if (after.type === "text" || after.type === "reasoning")
    return before?.type === after.type && before.text === after.text;
  if (after.type !== "tool" || before?.type !== "tool") return false;
  return (
    before.tool === after.tool &&
    before.callId === after.callId &&
    getToolPartStatus(before) === getToolPartStatus(after) &&
    getInputObject(before)?.command === getInputObject(after)?.command &&
    getToolDescription(before) === getToolDescription(after) &&
    getOutputText(before) === getOutputText(after) &&
    getOutputObject(before)?.stderr === getOutputObject(after)?.stderr &&
    getOutputObject(before)?.exitCode === getOutputObject(after)?.exitCode
  );
};

interface WorkingOutput {
  messages: readonly SessionMessage[];
  startedAt?: number;
  updated: ReadonlySet<string>;
}

export const advanceWorkingOutput = (
  previous: WorkingOutput | undefined,
  messages: readonly SessionMessage[],
  startedAt?: number,
): WorkingOutput => {
  if (previous?.messages === messages && previous.startedAt === startedAt) return previous;
  const updated = new Set(previous?.startedAt === startedAt ? previous?.updated : undefined);
  if (previous && startedAt !== undefined) {
    const earlier = new Map(activeTurnMessages(previous.messages).map((message) => [message.id, message]));
    for (const message of activeTurnMessages(messages)) {
      if (message.createdAt === undefined || message.createdAt >= startedAt || updated.has(message.id)) continue;
      const before = earlier.get(message.id);
      if (
        before &&
        message.parts.some((part, index) => isAgentOutput(part) && !sameOutput(before.parts[index], part))
      ) {
        updated.add(message.id);
      }
    }
  }
  return { messages, startedAt, updated };
};

export const getLatestWorkingOutput = (
  messages: readonly SessionMessage[],
  startedAt?: number,
  updated?: ReadonlySet<string>,
) => {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.delivery) continue;
    if (message.role === "user") break;
    if (message.role !== "assistant" && message.role !== "tool") continue;
    if (
      startedAt !== undefined &&
      message.createdAt !== undefined &&
      message.createdAt < startedAt &&
      !updated?.has(message.id)
    )
      continue;
    const output = message.parts.findLast(isAgentOutput);
    if (output) return output;
  }
};

export const getWorkingActivityLabel = (latestOutput?: ChatMessagePart, trailingTools?: { running: boolean }) => {
  if (trailingTools) return trailingTools.running ? "Running tools…" : "Thinking…";
  if (latestOutput && isRunningTool(latestOutput)) return "Running tools…";
  return latestOutput?.type === "text" ? "Responding…" : "Thinking…";
};

export interface ToolActivity {
  rowKey: string;
  startedAt?: number;
  announce?: boolean;
}

export const ToolActivityContext = createContext<ToolActivity | null>(null);

export const getToolGroupActivity = (
  activity: ToolActivity | null | undefined,
  rowKey: string | undefined,
  atEnd: boolean,
) => (activity && activity.rowKey === rowKey && atEnd ? activity : undefined);

export const getTrailingToolActivity = (
  rows: readonly ChatMessageRow[],
  startedAt?: number,
  latestOutput?: ChatMessagePart,
) => {
  const row = rows.findLast((candidate) => !candidate.message.delivery);
  if (row?.type !== "response") return;
  const { createdAt, parts } = row.message;
  const end = row.partRange?.end ?? parts.length;
  if (!isTimelineToolPart(parts[end - 1])) return;
  let current = startedAt === undefined || createdAt === undefined || createdAt >= startedAt;
  let running = false;
  for (let index = end - 1; index >= (row.partRange?.start ?? 0) && isTimelineToolPart(parts[index]); index--) {
    current ||= parts[index] === latestOutput;
    running ||= isRunningTool(parts[index]);
    if (current && running) break;
  }
  if (current) return { rowKey: row.key, running };
};
