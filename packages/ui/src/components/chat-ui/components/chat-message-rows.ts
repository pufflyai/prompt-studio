import {
  getAssistantMessageActionIndex,
  groupMessagesByTurn,
  type MessageGroup,
  projectChatMessages,
  type SessionMessage,
} from "./message-types";

import { isTimelineToolPart } from "./tool-invocation-parts";

export interface ChatMessagePartRange {
  start: number;
  end: number;
}

export type ChatMessageRow = {
  key: string;
  messageIds: string[];
  message: SessionMessage;
} & (
  | { type: "user"; endIndex: number }
  | {
      type: "response";
      userIndex: number | null;
      partRange?: ChatMessagePartRange;
      showAssistantActions: boolean;
      isActiveTurn: boolean;
      streaming: boolean;
    }
);

// Small response rows keep rich editors and tool views outside the viewport unmounted.
const MAX_RESPONSE_PARTS_PER_ROW = 4;
const ROW_KEY_PREFIX = "chat-row:";
const SOURCE_KEY_PREFIX = "chat-source:";
const CONTINUATION_KEY_PREFIX = "chat-continuation:";

const sourceRowKey = (key: string, turnKey?: string) =>
  turnKey !== undefined || key.startsWith(SOURCE_KEY_PREFIX) || key.startsWith(CONTINUATION_KEY_PREFIX)
    ? SOURCE_KEY_PREFIX + JSON.stringify([key, turnKey])
    : key;

export const isChatMessageContinuation = (row: ChatMessageRow) =>
  row.type === "response" && row.partRange !== undefined && row.partRange.end < row.message.parts.length;

const singlePart = (message: SessionMessage) => (message.parts.length === 1 ? message.parts[0] : undefined);

const hasSameSender = (first: SessionMessage, second: SessionMessage) =>
  first.sender?.type === second.sender?.type &&
  first.sender?.id === second.sender?.id &&
  first.sender?.name === second.sender?.name;

const repeatablePrompt = (group: MessageGroup) => {
  const part = singlePart(group.userMessage);
  if (group.userMessage.delivery || part?.type !== "text") return;
  if (group.responses.every((response) => singlePart(response)?.type === "error")) return part.text;
};

const appendResponseRows = (rows: ChatMessageRow[], response: Extract<ChatMessageRow, { type: "response" }>) => {
  const { message, key } = response;
  const partCount = message.parts.length;
  if (partCount <= MAX_RESPONSE_PARTS_PER_ROW) {
    rows.push(response);
    return;
  }
  for (let start = 0; start < partCount; ) {
    let end = Math.min(start + MAX_RESPONSE_PARTS_PER_ROW, partCount);
    // A collapsed group stays in one row even if it has more than four tools.
    while (isTimelineToolPart(message.parts[end - 1]) && isTimelineToolPart(message.parts[end])) end++;
    const isLast = end === partCount;
    rows.push({
      ...response,
      // The offset stays with the same content as later parts stream in.
      key: start === 0 ? key : `${CONTINUATION_KEY_PREFIX}${key}:${start}`,
      partRange: { start, end },
      showAssistantActions: isLast && response.showAssistantActions,
    });
    start = end;
  }
};

export const buildChatMessageRows = (
  leadingResponses: SessionMessage[],
  groups: MessageGroup[],
  streaming = false,
  projection?: Pick<ReturnType<typeof projectChatMessages>, "activityAnchors" | "turnsWithHiddenTrailingTools">,
) => {
  const rows: ChatMessageRow[] = [];
  const occurrences = new Map<string, number>();
  const claimRowKey = (key: string, copies = 1) => {
    // Replayed IDs must never share React state or measurements. Claim the parent key before splitting a reply.
    const occurrence = occurrences.get(key) ?? 0;
    occurrences.set(key, occurrence + 1);
    return copies > 1 || occurrence > 0 || key.startsWith(ROW_KEY_PREFIX)
      ? ROW_KEY_PREFIX + JSON.stringify([key, copies, occurrence])
      : key;
  };

  const appendResponses = (
    responses: SessionMessage[],
    userIndex: number | null,
    turnIndex: number,
    isActiveTurn: boolean,
  ) => {
    const actionIndex = projection?.turnsWithHiddenTrailingTools.has(turnIndex)
      ? null
      : getAssistantMessageActionIndex(responses);
    const turnKey = userIndex === null ? undefined : rows[userIndex].key;
    const keys = responses.map((message) =>
      sourceRowKey(projection?.activityAnchors.get(message) ?? message.animationKey ?? message.id, turnKey),
    );
    const copyCounts = new Map<string, number>();
    for (const key of keys) copyCounts.set(key, (copyCounts.get(key) ?? 0) + 1);
    for (const [index, message] of responses.entries()) {
      const part = singlePart(message);
      const previous = rows.at(-1);
      const previousPart = previous && singlePart(previous.message);
      if (
        part?.type === "error" &&
        previous?.type === "response" &&
        previous.userIndex === userIndex &&
        previous.message.role === message.role &&
        hasSameSender(previous.message, message) &&
        previousPart?.type === "error" &&
        previousPart.errorType === part.errorType &&
        previousPart.message === part.message
      ) {
        previous.messageIds.push(message.id);
        continue;
      }
      const isActionTarget = index === actionIndex;
      appendResponseRows(rows, {
        type: "response",
        // A newly ambiguous reply must not inherit measurements from the previously unambiguous row.
        key: claimRowKey(keys[index], copyCounts.get(keys[index])),
        message,
        messageIds: [message.id],
        userIndex,
        showAssistantActions: isActionTarget,
        isActiveTurn,
        streaming: streaming && isActiveTurn && isActionTarget,
      });
    }
  };

  appendResponses(leadingResponses, null, -1, groups.length === 0);
  for (let index = 0; index < groups.length; index++) {
    const group = groups[index];
    const userIndex = rows.length;
    const prompt = repeatablePrompt(group);
    let last = index;
    while (
      prompt !== undefined &&
      last + 1 < groups.length &&
      repeatablePrompt(groups[last + 1]) === prompt &&
      hasSameSender(group.userMessage, groups[last + 1].userMessage)
    )
      last++;
    const userRow: ChatMessageRow = {
      type: "user",
      key: claimRowKey(sourceRowKey(group.userMessage.animationKey ?? group.userMessage.id)),
      message: group.userMessage,
      messageIds: groups.slice(index, last + 1).map((turn) => turn.userMessage.id),
      endIndex: userIndex,
    };
    rows.push(userRow);
    const responses =
      last === index ? group.responses : groups.slice(index, last + 1).flatMap((turn) => turn.responses);
    appendResponses(responses, userIndex, last, last === groups.length - 1);
    userRow.endIndex = rows.length - 1;
    index = last;
  }

  return rows;
};

export const buildChatTranscript = (messages: SessionMessage[], streaming: boolean) => {
  const display = projectChatMessages(messages, { streaming });
  const { groups, leadingResponses } = groupMessagesByTurn(display.messages);
  return {
    messages: display.messages,
    rows: buildChatMessageRows(leadingResponses, groups, streaming, display),
  };
};

export const getChatStickyRowIndex = (rows: ChatMessageRow[], index: number) => {
  const row = rows[index];
  return row?.type === "user" ? index : (row?.userIndex ?? null);
};

export const hasChatRowGap = (rows: ChatMessageRow[], index: number) => {
  const next = rows[index + 1];
  return (
    Boolean(next) &&
    !isChatMessageContinuation(rows[index]) &&
    (next.type === "user" || getChatStickyRowIndex(rows, index) === null)
  );
};
