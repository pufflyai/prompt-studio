import { useContext } from "react";
import { ChatMessageListResponse, ChatMessageListUser } from "./chat-message-list-items";
import type { ChatMessagePartRange, ChatMessageRow } from "./chat-message-rows";
import { ChatUnreadRowContext } from "./chat-unread-marker";
import { ChatUnreadSeparator } from "./chat-unread-separator";
import type { SessionMessage } from "./message-types";
import type { ToolActivity } from "./working-activity";

interface ChatMessageRowLayoutProps {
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

// Keep pure row geometry separate from the live virtualizer's ref reads so the compiler can reuse it.
export const ChatMessageRowLayout = (props: ChatMessageRowLayoutProps) => {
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
