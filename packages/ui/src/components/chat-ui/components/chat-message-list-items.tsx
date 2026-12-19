import { Badge, Box } from "@chakra-ui/react";
import { ChatMessage } from "./ai-message";
import { useMessageFadeIn } from "./chat-message-animation";
import type { ChatMessagePartRange } from "./chat-message-rows";
import { MessageActionPanel } from "./message-action-panel";
import { MessagePartsRenderer } from "./message-parts-renderer";
import { getMessageOrigin, type SessionMessage } from "./message-types";
import type { ToolActivity } from "./working-activity";

interface ChatMessageListResponseProps {
  message: SessionMessage;
  animationKey?: string;
  continues?: boolean;
  partRange?: ChatMessagePartRange;
  occurrences?: number;
  streaming: boolean;
  hideQuestionForms?: boolean;
  animatedKeys?: Set<string>;
  toolActivity?: ToolActivity;
  showAssistantActions: boolean;
  onForkMessage?: (messageId: string) => void | Promise<void>;
  forkDisabledReason?: string;
}

export const ChatMessageListResponse = (props: ChatMessageListResponseProps) => {
  const {
    message,
    animationKey,
    continues,
    partRange,
    streaming,
    hideQuestionForms = false,
    animatedKeys,
    showAssistantActions,
    onForkMessage,
    forkDisabledReason,
  } = props;
  const fadeInProps = useMessageFadeIn(animationKey ?? message.animationKey ?? message.id, animatedKeys);
  const parts = partRange ? message.parts.slice(partRange.start, partRange.end) : message.parts;
  const displayed = partRange || animationKey !== undefined ? { ...message, animationKey, parts } : message;
  const from = getMessageOrigin(message.role);
  const showActions = from === "user" || (from === "assistant" && showAssistantActions);

  return (
    <ChatMessage.Root from={from} {...fadeInProps}>
      <ChatMessage.Content from={from}>
        <MessagePartsRenderer
          message={displayed}
          streaming={streaming && from === "assistant"}
          hideQuestionForms={hideQuestionForms}
          toolActivity={props.toolActivity}
        />
        <MessageOccurrences count={props.occurrences} />
        {!continues && (showActions || message.sender) ? (
          <MessageActionPanel
            message={message}
            showActions={showActions}
            onForkMessage={streaming ? undefined : onForkMessage}
            forkDisabledReason={forkDisabledReason}
          />
        ) : null}
      </ChatMessage.Content>
    </ChatMessage.Root>
  );
};

const MessageOccurrences = ({ count = 1 }: { count?: number }) =>
  count > 1 ? (
    <Badge size="sm" title={`${count} occurrences`} aria-label={`${count} occurrences`}>
      ×{count}
    </Badge>
  ) : null;

interface ChatMessageListUserProps {
  message: SessionMessage;
  animationKey: string;
  occurrences: number;
  animatedKeys?: Set<string>;
}

export const ChatMessageListUser = (props: ChatMessageListUserProps) => {
  const { message, animationKey, occurrences, animatedKeys } = props;
  const fadeInProps = useMessageFadeIn(animationKey, animatedKeys);

  return (
    <ChatMessage.Root from="user" delivery={message.delivery ?? "sent"} layout="stacked" {...fadeInProps}>
      <ChatMessage.Content from="user">
        <MessagePartsRenderer message={message} />
      </ChatMessage.Content>
      <Box className="ps-chat-user-message-actions">
        <MessageOccurrences count={occurrences} />
        <MessageActionPanel message={message} />
      </Box>
    </ChatMessage.Root>
  );
};
