import { Component, useContext } from "react";
import { type ChatImageHistory, ChatImageHistoryContext, emptyChatImageSources } from "../links/chat-image-sources";
import { ChatMessageListResponse, ChatMessageListUser } from "./chat-message-list-items";
import type { ChatMessagePartRange, ChatMessageRow } from "./chat-message-rows";
import { ChatUnreadRowContext } from "./chat-unread-marker";
import { ChatUnreadSeparator } from "./chat-unread-separator";
import type { ChatMessagePart, SessionMessage } from "./message-types";
import type { ToolActivity } from "./working-activity";

interface ChatMessageRowLayoutProps {
  imageHistory?: ChatImageHistory;
  rowType: ChatMessageRow["type"];
  rowId: string;
  continues: boolean;
  partRange?: ChatMessagePartRange;
  occurrences: number;
  message: SessionMessage;
  index: number;
  start: number;
  hasGap: boolean;
  measureElement: (element: HTMLDivElement | null) => void;
  animatedKeys?: Set<string>;
  toolActivity?: ToolActivity;
  streaming: boolean;
  hideQuestionForms: boolean;
  showAssistantActions: boolean;
  onForkMessage?: (messageId: string) => void | Promise<void>;
  forkDisabledReason?: string;
}

const sameFields = <T extends object>(before: T, after: T) =>
  Object.keys(before).length === Object.keys(after).length &&
  (Object.keys(before) as (keyof T)[]).every((key) => Object.hasOwn(after, key) && Object.is(before[key], after[key]));

const sameImages = (part: ChatMessagePart, before?: ChatImageHistory, after?: ChatImageHistory) => {
  if (part.type !== "text" || before === after) return true;
  const previous = before?.get(part) ?? emptyChatImageSources;
  const next = after?.get(part) ?? emptyChatImageSources;
  if (previous === next) return true;
  if (previous.size !== next.size) return false;
  for (const [source, url] of previous) if (next.get(source) !== url) return false;
  return true;
};

const sameContent = (before: ChatMessageRowLayoutProps, after: ChatMessageRowLayoutProps) => {
  const { message, partRange, imageHistory } = before;
  if (message === after.message && imageHistory === after.imageHistory) return true;
  // Merging tool activity or filtering hidden parts creates a new wrapper around unchanged parts.
  const { parts, ...fields } = message;
  const { parts: nextParts, ...nextFields } = after.message;
  if (!sameFields(fields, nextFields)) return false;
  // Only the final row owns Copy, which reads the full response.
  if (!before.continues && parts.length !== nextParts.length) return false;
  const start = before.continues && partRange ? partRange.start : 0;
  const end = before.continues && partRange ? partRange.end : parts.length;
  for (let i = start; i < end; i++) {
    if (parts[i] !== nextParts[i] || !sameImages(parts[i], imageHistory, after.imageHistory)) return false;
  }
  return true;
};

const rowLayout = (props: ChatMessageRowLayoutProps) => {
  const { message, imageHistory, onForkMessage, partRange, ...layout } = props;
  return { ...layout, canFork: Boolean(onForkMessage), partStart: partRange?.start, partEnd: partRange?.end };
};

// Virtualization recreates the list of elements every frame. Keep the comparison local to mounted
// rows and forward events through the current props even when their content hasn't changed.
export class ChatMessageRowLayout extends Component<ChatMessageRowLayoutProps> {
  private fork = (id: string) => this.props.onForkMessage?.(id);

  shouldComponentUpdate(next: ChatMessageRowLayoutProps) {
    return !sameFields(rowLayout(this.props), rowLayout(next)) || !sameContent(this.props, next);
  }

  render() {
    const { imageHistory, onForkMessage } = this.props;
    const row = <ChatRow {...this.props} onForkMessage={onForkMessage && this.fork} />;
    return imageHistory ? <ChatImageHistoryContext value={imageHistory}>{row}</ChatImageHistoryContext> : row;
  }
}

const ChatRow = (props: ChatMessageRowLayoutProps) => {
  const {
    rowType,
    rowId,
    continues,
    partRange,
    message,
    index,
    start,
    hasGap,
    measureElement,
    animatedKeys,
    streaming,
    hideQuestionForms,
    showAssistantActions,
    onForkMessage,
    forkDisabledReason,
  } = props;
  const newRowKey = useContext(ChatUnreadRowContext);
  const unreadMarker = rowId === newRowKey ? <ChatUnreadSeparator /> : null;
  return (
    <div
      className="ps-chat-message-row-layout"
      ref={measureElement}
      data-index={index}
      data-chat-message-list-item={rowType}
      data-chat-message-id={continues ? undefined : message.id}
      data-chat-row-key={rowId}
      data-chat-row-continues={continues ? "" : undefined}
      data-chat-row-gap={hasGap ? "" : undefined}
      style={{ top: start }}
    >
      {unreadMarker}
      {rowType === "user" ? (
        <ChatMessageListUser
          message={message}
          animationKey={rowId}
          occurrences={props.occurrences}
          animatedKeys={animatedKeys}
        />
      ) : (
        <ChatMessageListResponse
          toolActivity={props.toolActivity}
          message={message}
          animationKey={rowId}
          continues={continues}
          partRange={partRange}
          occurrences={props.occurrences}
          streaming={streaming}
          hideQuestionForms={hideQuestionForms}
          animatedKeys={animatedKeys}
          showAssistantActions={showAssistantActions}
          onForkMessage={onForkMessage}
          forkDisabledReason={forkDisabledReason}
        />
      )}
    </div>
  );
};
