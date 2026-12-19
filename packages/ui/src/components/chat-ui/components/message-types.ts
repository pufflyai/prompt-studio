// Keep the non-alert session parts aligned with pstdio-api-contracts/src/session-messages.ts.
// @pstdio/ui cannot import that private package, so the public UI contract owns this copy.
export type SessionMessageRole = "user" | "assistant" | "tool" | "system" | "developer";
export type SessionMessageSender = { type: "session" | "user"; id: string; name: string; requestId?: string };

export type TextPart = { type: "text"; text: string };

export type ReasoningPart = { type: "reasoning"; text: string };

export type ToolPartActionType = "read" | "write" | "execute" | "network" | "other";

export type ToolPartStatus = "pending" | "running" | "completed" | "failed" | "denied";

export type ToolPart = {
  type: "tool";
  tool: string;
  callId?: string;
  actionType?: ToolPartActionType;
  status?: ToolPartStatus;
  state?: {
    status?: string;
    input?: unknown;
    output?: unknown;
    errorText?: string;
    metadata?: unknown;
  };
};

export const getToolPartStatus = (part: ToolPart) => {
  const nativeStatus = part.state?.status;
  switch (nativeStatus) {
    case "error":
    case "output-error":
    case "output_error":
      return "failed";
    case "input-streaming":
    case "input_streaming":
    case "inProgress":
    case "in_progress":
    case "running":
      return "running";
    case "pending":
    case "completed":
    case "failed":
    case "denied":
      return nativeStatus;
    default:
      return part.status ?? nativeStatus;
  }
};

export type StepStartPart = { type: "step-start"; snapshot?: string };

export type StepFinishPart = {
  type: "step-finish";
  reason?: string;
  snapshot?: string;
  cost?: number;
  tokens?: unknown;
};

export type PatchPart = { type: "patch"; hash?: string; files?: unknown };

export type FilePart = {
  type: "file";
  fileId?: string;
  mediaType?: string;
  filename?: string;
  size?: number;
  url: string;
};

export type LoadingPart = { type: "loading" };

export type ErrorPart = {
  type: "error";
  errorType: "timeout" | "crash" | "permission" | "other";
  message?: string;
};

export type TokenUsagePart = {
  type: "token_usage";
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
};

export type AlertPart = {
  type: "alert";
  status: "info" | "warning" | "error" | "success" | "loading";
  title: string;
  message?: string;
};

export type SessionMessagePart =
  | TextPart
  | ReasoningPart
  | ToolPart
  | StepStartPart
  | StepFinishPart
  | PatchPart
  | FilePart
  | LoadingPart
  | ErrorPart
  | TokenUsagePart;

export type ChatMessagePart = SessionMessagePart | AlertPart;

export type SessionMessage = {
  id: string;
  sender?: SessionMessageSender;
  /** Shared by optimistic and confirmed copies so delivery does not replay the entrance animation. */
  animationKey?: string;
  role: SessionMessageRole;
  parts: ChatMessagePart[];
  index?: number;
  createdAt?: number;
  // "unsent": a message the user sent that never reached the server. It stays until resent or removed.
  // "pending": input handed to running work that the agent has not read yet. It does not start a new turn.
  delivery?: "unsent" | "pending";
  modelId?: string;
  providerId?: string;
  tokens?: {
    input?: number;
    output?: number;
    reasoning?: number;
    cache?: { read?: number; write?: number };
  };
};

export type QueuedFollowUp = {
  /** The request is being saved. Queue actions become available after it is accepted. */
  sending?: boolean;
  revision?: string;
  model?: string | null;
  params?: Record<string, string | boolean>;
  activeRunStartedAt?: string | null;
  steeringUnavailableReason?: string | null;
  steeringDelivery?: { id: string; runStartedAt: string } | null;
  id: string;
  prompt: string;
  attachments?: Array<{
    id: string;
    name: string;
    size?: number;
    mediaType?: string;
    url?: string;
  }>;
  position?: number;
};

export type MessageOrigin = "user" | "assistant" | "developer";

export const getMessageOrigin = (role: string): MessageOrigin => {
  if (role === "user" || role === "assistant" || role === "developer") return role;
  return "assistant";
};

const isReasoningToolOnlyMessage = (message: SessionMessage) => {
  const parts = message.parts ?? [];
  if (parts.length === 0) return false;

  const hasTextPart = parts.some((part) => part.type === "text" && "text" in part);
  if (hasTextPart) return false;

  return parts.some((part) => part.type === "reasoning" || part.type === "tool");
};

const isVisibleText = (part: TextPart | ReasoningPart) => part.text.trim().length > 0;

const isVisibleAlert = (part: AlertPart) => part.title.trim().length > 0 || Boolean(part.message?.trim());

const isDisplayRenderablePart = (part: ChatMessagePart) => {
  switch (part.type) {
    case "text":
    case "reasoning":
      return isVisibleText(part);
    case "tool":
    case "file":
    case "error":
      return true;
    case "alert":
      return isVisibleAlert(part);
    default:
      return false;
  }
};

// Questions are interaction content and must remain visible even without a later assistant response.
const isActivityPart = (part: ChatMessagePart) =>
  part.type === "reasoning" || (part.type === "tool" && part.tool.toLowerCase() !== "question");

const isActivityOnlyMessage = (message: SessionMessage) => {
  if (message.role === "user") return false;
  if (message.parts.length === 0) return false;
  return message.parts.every(isActivityPart);
};

const isSettledToolPart = (part: ChatMessagePart) => {
  if (part.type !== "tool" || part.tool.toLowerCase() === "question") return false;
  const status = getToolPartStatus(part);
  return status === "completed" || status === "failed" || status === "denied";
};

const settledToolActivity = (message: SessionMessage) => {
  const parts = message.parts.filter(isSettledToolPart);
  return parts.length ? [{ ...message, parts }] : [];
};

const mergeBufferedActivity = (messages: SessionMessage[]) => {
  if (messages.length === 0) return null;

  const [first, ...rest] = messages;
  if (!first) return null;

  return {
    ...first,
    role: "assistant",
    parts: messages.flatMap((message) => message.parts),
    modelId: rest.at(-1)?.modelId ?? first.modelId,
    providerId: rest.at(-1)?.providerId ?? first.providerId,
  } satisfies SessionMessage;
};

export const mergeReasoningToolOnlyMessages = (messages: SessionMessage[]) => {
  const merged: SessionMessage[] = [];

  for (const message of messages) {
    const previous = merged[merged.length - 1];

    if (previous && previous.role === message.role && isReasoningToolOnlyMessage(message)) {
      previous.parts = [...(previous.parts ?? []), ...(message.parts ?? [])];
      continue;
    }

    merged.push({
      ...message,
      parts: [...(message.parts ?? [])],
    });
  }

  return merged;
};

export const projectChatMessages = (messages: SessionMessage[], options: { streaming?: boolean } = {}) => {
  const normalized: SessionMessage[] = [];
  const activityAnchors = new Map<SessionMessage, string>();
  const turnsWithHiddenTrailingTools = new Set<number>();
  let activityBuffer: SessionMessage[] = [];
  let turnIndex = -1;

  const clearActivityBuffer = () => {
    activityBuffer = [];
  };

  const flushTrailingActivity = (includeIncomplete: boolean) => {
    const activity = includeIncomplete ? activityBuffer : activityBuffer.flatMap(settledToolActivity);
    const trailing = mergeBufferedActivity(activity);
    if (trailing) normalized.push(trailing);
    else if (activityBuffer.some((message) => message.parts.some((part) => part.type === "tool"))) {
      turnsWithHiddenTrailingTools.add(turnIndex);
    }
    clearActivityBuffer();
  };

  for (const message of messages) {
    const displayParts = (message.parts ?? []).filter(
      (part) => !(message.role === "system" && part.type === "text") && isDisplayRenderablePart(part),
    );
    if (displayParts.length === 0) continue;

    const displayMessage = displayParts.length === message.parts.length ? message : { ...message, parts: displayParts };

    if (displayMessage.role === "user") {
      flushTrailingActivity(Boolean(options.streaming));
      normalized.push(displayMessage);
      turnIndex++;
      continue;
    }

    if (isActivityOnlyMessage(displayMessage)) {
      activityBuffer.push(displayMessage);
      continue;
    }

    if (activityBuffer.length > 0) {
      const firstActivity = activityBuffer[0];
      const response = {
        ...displayMessage,
        parts: [...activityBuffer.flatMap((activity) => activity.parts), ...displayMessage.parts],
      };
      activityAnchors.set(response, firstActivity.animationKey ?? firstActivity.id);
      normalized.push(response);
      clearActivityBuffer();
      continue;
    }

    normalized.push(displayMessage);
  }

  flushTrailingActivity(Boolean(options.streaming));

  return { messages: normalized, activityAnchors, turnsWithHiddenTrailingTools };
};

export const normalizeChatMessagesForDisplay = (messages: SessionMessage[], options: { streaming?: boolean } = {}) =>
  projectChatMessages(messages, options).messages;

export interface MessageGroup {
  userMessage: SessionMessage;
  responses: SessionMessage[];
}

export const getAssistantMessageActionIndex = (messages: SessionMessage[]) => {
  const lastMessage = messages.at(-1);
  if (lastMessage?.role !== "assistant") return null;

  const lastTextOrTool = lastMessage.parts.findLast(
    (part) => part.type === "tool" || (part.type === "text" && isVisibleText(part)),
  );
  return lastTextOrTool?.type === "text" ? messages.length - 1 : null;
};

// Groups messages into turns: each group starts with a user message
// followed by all non-user messages until the next user message.
export const groupMessagesByTurn = (messages: SessionMessage[]) => {
  const groups: MessageGroup[] = [];
  const leadingResponses: SessionMessage[] = [];

  for (const message of messages) {
    if (message.role === "user") {
      groups.push({ userMessage: message, responses: [] });
    } else if (groups.length > 0) {
      groups[groups.length - 1].responses.push(message);
    } else {
      leadingResponses.push(message);
    }
  }

  return { groups, leadingResponses };
};
