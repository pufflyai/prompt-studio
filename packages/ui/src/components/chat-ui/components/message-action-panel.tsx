import { HStack, IconButton } from "@chakra-ui/react";
import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AlertMessage } from "@/components/primitives/alert";
import { Tooltip } from "@/components/primitives/tooltip";
import { MessageForkAction } from "./message-fork-action";
import { hasVisibleMessageSender, MessageSender } from "./message-sender";
import { getMessageTimestampLabel, MessageTimestamp } from "./message-timestamp";
import type { ChatMessagePart, SessionMessage } from "./message-types";

interface MessageActionPanelProps {
  message: SessionMessage;
  showActions?: boolean;
  onForkMessage?: (messageId: string) => void | Promise<void>;
  forkDisabledReason?: string;
}

const isCopyablePart = (part: ChatMessagePart): part is Extract<ChatMessagePart, { type: "text" }> => {
  return part.type === "text";
};

export const getMessageCopyText = (message: SessionMessage) => {
  return (message.parts ?? [])
    .filter(isCopyablePart)
    .map((part) => part.text.trim())
    .filter(Boolean)
    .join("\n\n");
};

const CopyMessageAction = ({ copyText }: { copyText: string }) => {
  const [isCopied, setIsCopied] = useState(false);
  const copyResetTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyResetTimeoutRef.current !== null) {
        window.clearTimeout(copyResetTimeoutRef.current);
      }
    };
  }, []);

  const copyMessage = async () => {
    if (!copyText) return;

    try {
      await navigator.clipboard.writeText(copyText);
      setIsCopied(true);
      if (copyResetTimeoutRef.current !== null) {
        window.clearTimeout(copyResetTimeoutRef.current);
      }
      copyResetTimeoutRef.current = window.setTimeout(() => setIsCopied(false), 1200);
    } catch {
      setIsCopied(false);
    }
  };

  return (
    <Tooltip content={isCopied ? "Copied" : "Copy message"}>
      <IconButton aria-label={isCopied ? "Copied" : "Copy message"} variant="ghost" size="2xs" onClick={copyMessage}>
        {isCopied ? <Check size={12} /> : <Copy size={12} />}
      </IconButton>
    </Tooltip>
  );
};

export const MessageActionPanel = (props: MessageActionPanelProps) => {
  const { message, showActions = true, onForkMessage, forkDisabledReason } = props;
  const [forkError, setForkError] = useState<string>();
  const hasSender = hasVisibleMessageSender(message.sender);
  const copyText = showActions ? getMessageCopyText(message) : "";
  const timestampLabel = showActions ? getMessageTimestampLabel(message) : "";
  const unsent = message.delivery === "unsent";
  const showTray = copyText || (timestampLabel && !unsent);
  if (!hasSender && !copyText && !timestampLabel) return null;
  const sender = <MessageSender sender={message.sender} />;
  const isUserMessage = message.role === "user";
  return (
    <>
      {/* Selecting across messages takes their text, not the sender and time between them. */}
      <HStack gap="xs" minH="6" userSelect="none">
        {!isUserMessage && sender}
        {unsent && timestampLabel ? <MessageTimestamp message={message} /> : null}
        {showTray ? (
          <HStack
            data-chat-message-action-panel="true"
            gap="2xs"
            opacity="0"
            pointerEvents="none"
            transition="opacity 120ms ease"
            css={messageActionPanelHoverStyles}
          >
            {!unsent && timestampLabel ? <MessageTimestamp message={message} /> : null}
            {copyText ? <CopyMessageAction copyText={copyText} /> : null}
            {copyText && message.role === "assistant" && onForkMessage ? (
              <MessageForkAction
                messageId={message.id}
                onForkMessage={onForkMessage}
                disabledReason={forkDisabledReason}
                onErrorChange={setForkError}
              />
            ) : null}
          </HStack>
        ) : null}
        {isUserMessage && sender}
      </HStack>
      {forkError ? (
        <AlertMessage compact status="error" title={forkError} onClose={() => setForkError(undefined)} />
      ) : null}
    </>
  );
};

const messageActionPanelHoverStyles = {
  "[data-chat-message-with-actions]:hover &, [data-chat-message-with-actions]:has(:focus-visible) &": {
    opacity: 1,
    pointerEvents: "auto",
  },
  ".ai-message__root:hover &, .ai-message__root:has(:focus-visible) &": {
    opacity: 1,
    pointerEvents: "auto",
  },
  "[data-scope='ai-message'][data-part='root']:hover &, [data-scope='ai-message'][data-part='root']:has(:focus-visible) &":
    {
      opacity: 1,
      pointerEvents: "auto",
    },
};
