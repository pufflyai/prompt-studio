import type { ComponentPropsWithRef } from "react";
import "./chat-transcript.css";

interface MessageVariantProps {
  from?: "user" | "assistant" | "developer";
  size?: "sm" | "md" | "lg";
  shape?: "rounded" | "pill" | "square";
  delivery?: "sent" | "unsent";
}

export interface MessageRootProps extends ComponentPropsWithRef<"div">, MessageVariantProps {}
export const MessageRoot = (props: MessageRootProps) => {
  const { from = "user", size = "md", shape = "rounded", delivery = "sent", className, ...rest } = props;
  return (
    <div
      {...rest}
      className={className ? `ai-message__root ${className}` : "ai-message__root"}
      data-from={from}
      data-size={size}
      data-shape={shape}
      data-delivery={delivery}
    />
  );
};

export interface MessageContentProps extends ComponentPropsWithRef<"div">, MessageVariantProps {}
export const MessageContent = (props: MessageContentProps) => {
  const { from, size, shape, delivery, className, ...rest } = props;
  return (
    <div
      {...rest}
      className={className ? `ai-message__content ${className}` : "ai-message__content"}
      data-from={from}
      data-size={size}
      data-shape={shape}
      data-delivery={delivery}
    />
  );
};

export const ChatMessage = {
  Root: MessageRoot,
  Content: MessageContent,
} as const;
