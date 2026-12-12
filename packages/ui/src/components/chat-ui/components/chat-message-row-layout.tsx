import { useContext } from "react";
import { ChatMessageListResponse } from "./chat-message-list-items";
import type { ChatMessagePartRange, ChatMessageRow } from "./chat-message-rows";
import { ChatUnreadRowContext } from "./chat-unread-marker";
import { ChatUnreadSeparator } from "./chat-unread-separator";
import type { SessionMessage } from "./message-types";
import { StickyUserMessage } from "./sticky-user-message";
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
  height?: number;
  hasGap: boolean;
  measureElement: (element: HTMLDivElement | null) => void;
  expanded: boolean;
  animatedKeys?: Set<string>;
  toolActivity?: ToolActivity;
  onToggleStickyMessage: (rowKey: string) => void;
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
    height,
    hasGap,
    measureElement,
    expanded,
    animatedKeys,
    onToggleStickyMessage,
    streaming,
    hideQuestionForms,
    showAssistantActions,
    onForkMessage,
    forkDisabledReason,
  } = props;
  const newRowKey = useContext(ChatUnreadRowContext);
  const unreadMarker = rowId === newRowKey ? <ChatUnreadSeparator /> : null;
  if (rowType === "user") {
    return (
      <div className="ps-chat-user-row-layout" style={{ top: start, height }}>
        {/* Native sticky layout follows every scroll frame, including within one response. */}
        <StickyUserMessage
          message={message}
          rowKey={rowId}
          occurrences={props.occurrences}
          expanded={expanded}
          animatedKeys={animatedKeys}
          onToggle={onToggleStickyMessage}
          leading={unreadMarker}
          layoutRef={measureElement}
          layoutProps={{
            "data-index": index,
            "data-chat-message-list-item": "user",
            "data-chat-message-id": message.id,
            "data-chat-row-key": rowId,
            "data-chat-row-gap": hasGap ? "" : undefined,
          }}
        />
      </div>
    );
  }
  return (
    <div
      className="ps-chat-response-row-layout"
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
    </div>
  );
};
