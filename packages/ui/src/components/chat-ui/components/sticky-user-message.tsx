import { useLayoutEffect, useRef, useState, type WheelEvent } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { ChatMessage } from "./ai-message";
import { useMessageFadeIn } from "./chat-message-animation";
import { MessageOccurrences, StickyMessageToggle } from "./chat-message-list-items";
import { shouldStopStickyUserMessageWheel } from "./chat-panel-sticky-user-message";
import { MessageActionPanel } from "./message-action-panel";
import { MessagePartsRenderer } from "./message-parts-renderer";
import type { SessionMessage } from "./message-types";

interface StickyUserMessageProps {
  message: SessionMessage;
  expanded: boolean;
  occurrences?: number;
  animatedKeys: Set<string>;
  onToggle: (messageId: string) => void;
}

const handleWheel = (event: WheelEvent<HTMLElement>) => {
  if (shouldStopStickyUserMessageWheel(event.currentTarget, event.deltaY)) event.stopPropagation();
};

export function StickyUserMessage(props: StickyUserMessageProps) {
  const { message, expanded, animatedKeys, onToggle } = props;
  const fadeInProps = useMessageFadeIn(message.animationKey ?? message.id, animatedKeys);
  const viewportRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [collapsible, setCollapsible] = useState(false);
  const isExpanded = collapsible && expanded;
  const viewportProps = {
    style: {
      maxHeight: isExpanded ? "calc(min(70dvh, calc(100dvh - 12rem), 22rem) - 2rem)" : "6rem",
      overflowY: isExpanded ? ("auto" as const) : ("hidden" as const),
    },
    "data-sticky-user-message-content": isExpanded ? "expanded" : "collapsed",
    onWheel: isExpanded ? handleWheel : undefined,
  };

  useLayoutEffect(() => {
    const body = bodyRef.current!;
    const preview = previewRef.current!;
    const measure = () => {
      setCollapsible(body.getBoundingClientRect().height > preview.getBoundingClientRect().height + 1);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    observer.observe(preview);
    measure();
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!isExpanded) viewportRef.current!.scrollTop = 0;
  }, [isExpanded]);

  const actions = (
    <div className="pstdio-flex" style={{ alignItems: "center", gap: "var(--pstdio-space-md)" }}>
      <MessageOccurrences count={props.occurrences} />
      <MessageActionPanel message={message} alwaysVisible copyAlwaysVisible={false} />
    </div>
  );
  return (
    <ChatMessage.Root from="user" delivery={message.delivery ?? "sent"} {...fadeInProps}>
      <ChatMessage.Content from="user" className="pstdio-sticky-message">
        <div ref={previewRef} className="pstdio-sticky-message-preview" aria-hidden="true" />
        <ScrollArea viewportRef={viewportRef} showVerticalScrollbar={isExpanded} viewportProps={viewportProps}>
          <div ref={bodyRef} className="pstdio-sticky-message-body">
            <MessagePartsRenderer message={message} />
          </div>
        </ScrollArea>
        {!collapsible ? <div className="pstdio-sticky-message-actions">{actions}</div> : null}
        {collapsible ? (
          <StickyMessageToggle
            expanded={isExpanded}
            label={isExpanded ? "Show less" : "Show more"}
            onClick={() => onToggle(message.animationKey ?? message.id)}
            actionPanel={actions}
          />
        ) : null}
      </ChatMessage.Content>
    </ChatMessage.Root>
  );
}
