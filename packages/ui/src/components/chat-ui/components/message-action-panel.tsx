import { Button } from "@ui-sdk/react/button";
import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import { MessageForkAction } from "./message-fork-action";
import { hasVisibleMessageSender, MessageSender } from "./message-sender";
import type { ChatMessagePart, SessionMessage } from "./message-types";
import "./chat-message-chrome.css";

interface MessageActionPanelProps {
  message: SessionMessage;
  showActions?: boolean;
  alwaysVisible?: boolean;
  copyAlwaysVisible?: boolean;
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

export const getMessageTimestampLabel = (message: SessionMessage, locale?: string, timeZone?: string) => {
  if (message.delivery === "unsent") return "Not sent";
  if (!message.createdAt) return "";

  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(message.createdAt));
};

export const MessageActionPanel = (props: MessageActionPanelProps) => {
  const {
    message,
    showActions = true,
    alwaysVisible = false,
    copyAlwaysVisible = alwaysVisible,
    onForkMessage,
    forkDisabledReason,
  } = props;
  const [isCopied, setIsCopied] = useState(false);
  const copyResetTimeoutRef = useRef<number | null>(null);
  const hasSender = hasVisibleMessageSender(message.sender);
  const trayVisible = alwaysVisible || hasSender;
  const { copyText, timestampLabel } = showActions
    ? { copyText: getMessageCopyText(message), timestampLabel: getMessageTimestampLabel(message) }
    : { copyText: "", timestampLabel: "" };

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

  if (!hasSender && !copyText && !timestampLabel) return null;

  return (
    <div data-chat-message-action-panel="true" data-reveal-on-interaction={!trayVisible || undefined}>
      <MessageSender sender={message.sender} />
      {timestampLabel ? <span className="pstdio-chat-message-time">{timestampLabel}</span> : null}
      {copyText ? (
        <div className="pstdio-chat-message-copy" data-reveal-on-interaction={!copyAlwaysVisible || undefined}>
          <Tooltip content={isCopied ? "Copied" : "Copy message"}>
            <Button
              aria-label={isCopied ? "Copied" : "Copy message"}
              data-variant="ghost"
              data-size="2xs"
              onClick={copyMessage}
            >
              {isCopied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
            </Button>
          </Tooltip>
        </div>
      ) : null}
      {copyText && message.role === "assistant" && onForkMessage ? (
        <MessageForkAction messageId={message.id} onForkMessage={onForkMessage} disabledReason={forkDisabledReason} />
      ) : null}
    </div>
  );
};
