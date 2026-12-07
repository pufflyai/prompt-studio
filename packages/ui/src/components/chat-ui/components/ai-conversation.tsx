import { Button } from "@ui-sdk/react/button";
import { ArrowDownIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { StickToBottom, useStickToBottomContext } from "use-stick-to-bottom";
import { useConversationVisibility } from "./use-conversation-visibility";
import "./ai-conversation.css";

export type ConversationRootProps = ComponentProps<typeof StickToBottom>;

export const ConversationRoot = ({ className, ...props }: ConversationRootProps) => (
  <StickToBottom
    aria-roledescription="conversation"
    initial="instant"
    resize="instant"
    role="log"
    {...props}
    className={["pstdio-conversation", className].filter(Boolean).join(" ")}
  />
);

export type ConversationContentProps = ComponentProps<"div">;

export const ConversationContent = ({ children, className, ...props }: ConversationContentProps) => {
  const { contentRef, scrollRef } = useStickToBottomContext();
  useConversationVisibility();

  // Keep the viewport attributes used by the frozen streaming benchmark.
  return (
    <div {...props} data-part="root" className={["pstdio-conversation-scroll", className].filter(Boolean).join(" ")}>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: The viewport receives native keyboard scrolling. */}
      <div ref={scrollRef} data-part="viewport" data-conversation-viewport tabIndex={0}>
        {/* biome-ignore lint/a11y/useSemanticElements: Virtual transcript rows require a div measurement surface. */}
        <div ref={contentRef} className="pstdio-conversation-column" aria-live="polite" role="list">
          {children}
        </div>
      </div>
    </div>
  );
};

export type ConversationScrollButtonProps = ComponentProps<typeof Button>;

export const ConversationScrollButton = (props: ConversationScrollButtonProps) => {
  const { isAtBottom, scrollToBottom } = useStickToBottomContext();
  if (isAtBottom) return null;

  return (
    <div className="pstdio-conversation-jump">
      <Button data-variant="outline" data-size="xs" {...props} onClick={props.onClick ?? (() => void scrollToBottom())}>
        <ArrowDownIcon size={16} aria-hidden />
      </Button>
    </div>
  );
};

export const ChatPrimitives = {
  Root: ConversationRoot,
  Viewport: ConversationContent,
  ScrollToBottom: ConversationScrollButton,
} as const;
