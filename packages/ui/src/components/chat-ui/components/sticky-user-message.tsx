import { Box, Flex, useSlotRecipe } from "@chakra-ui/react";
import { type ReactNode, type Ref, useEffect, useLayoutEffect, useRef, useState, type WheelEvent } from "react";
import { useStickToBottomContext } from "use-stick-to-bottom";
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
  rowKey: string;
  expanded: boolean;
  occurrences?: number;
  animatedKeys?: Set<string>;
  onToggle: (rowKey: string) => void;
  layoutRef: Ref<HTMLDivElement>;
  layoutProps: Record<`data-${string}`, string | number | undefined>;
  /** Shown above the message inside its measured row, such as the unread marker. */
  leading?: ReactNode;
}

const handleWheel = (event: WheelEvent<HTMLElement>) => {
  if (shouldStopStickyUserMessageWheel(event.currentTarget, event.deltaY)) event.stopPropagation();
};

// The message sits in the transcript at full length. Once it scrolls past the top, a pinned copy keeps the
// turn's prompt in view; only that copy is shortened, so pinning never changes the transcript's layout.
export function StickyUserMessage(props: StickyUserMessageProps) {
  const { message, rowKey, expanded, animatedKeys, onToggle } = props;
  const { scrollRef } = useStickToBottomContext();
  const fadeInProps = useMessageFadeIn(rowKey, animatedKeys);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [collapsible, setCollapsible] = useState(false);
  const [stuck, setStuck] = useState(false);
  const recipe = useSlotRecipe({ key: "stickyUserMessage" });
  const isExpanded = collapsible && expanded;
  const styles = recipe({ expanded: isExpanded });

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

  // The scroll container attaches its ref after the rows' layout effects, so observe once the commit is done.
  useEffect(() => {
    const root = scrollRef.current;
    const sentinel = sentinelRef.current!;
    if (!root) return;
    const isAbove = (top: number, rootTop: number) => top < rootTop;
    const update = () => setStuck(isAbove(sentinel.getBoundingClientRect().top, root.getBoundingClientRect().top));
    update();
    const observer = new IntersectionObserver(
      ([entry]) => {
        setStuck(!entry.isIntersecting && isAbove(entry.boundingClientRect.top, entry.rootBounds?.top ?? 0));
      },
      { root },
    );
    observer.observe(sentinel);
    // A fast scroll can carry the sentinel from below the viewport to above it without ever intersecting, which the
    // observer does not report, so scrolling rechecks its side too.
    root.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      root.removeEventListener("scroll", update);
    };
  }, [scrollRef]);

  const actions = (
    <Flex align="center" gap="xs">
      <MessageOccurrences count={props.occurrences} />
      <MessageActionPanel message={message} />
    </Flex>
  );
  const delivery = message.delivery ?? "sent";
  const toggle = () => onToggle(rowKey);
  const parts = <MessagePartsRenderer message={message} />;

  // The time and copy actions sit under the message in the transcript, so the pinned copy shows only text.
  // Its text repeats the transcript, so it is inert: assistive technology and Tab reach the message once, in the
  // transcript, while the toggle beside it stays reachable.
  const pinnedBody = (
    <Box css={styles.body} inert>
      {parts}
    </Box>
  );
  let pinnedContent = pinnedBody;
  if (collapsible) {
    const expandedViewportProps = {
      css: styles.viewport,
      "data-sticky-user-message-content": "expanded",
      onWheel: handleWheel,
    };
    const label = isExpanded ? "Show less" : "Show more";
    pinnedContent = (
      <>
        {isExpanded ? (
          <ScrollArea showVerticalScrollbar viewportProps={expandedViewportProps}>
            {pinnedBody}
          </ScrollArea>
        ) : (
          <Box css={styles.viewport} data-sticky-user-message-content="collapsed">
            {pinnedBody}
          </Box>
        )}
        <StickyMessageToggle expanded={isExpanded} label={label} onClick={toggle} />
      </>
    );
  }

  return (
    <>
      <div className="ps-chat-user-message-layout" ref={props.layoutRef} {...props.layoutProps}>
        {props.leading}
        <Box ref={sentinelRef} css={styles.sentinel} aria-hidden="true" />
        <ChatMessage.Root from="user" delivery={delivery} flexDirection="column" gap="0" {...fadeInProps}>
          <ChatMessage.Content from="user" css={styles.root}>
            <Box ref={previewRef} css={styles.preview} aria-hidden="true" />
            <Box ref={bodyRef} css={styles.body}>
              {parts}
            </Box>
          </ChatMessage.Content>
          {/* Revealed on hover underneath the bubble, outside it. */}
          <Box css={styles.actions}>{actions}</Box>
        </ChatMessage.Root>
      </div>
      {stuck ? (
        <div className="ps-chat-sticky-row-layout" data-chat-sticky-user-message="">
          <ChatMessage.Root from="user" delivery={delivery}>
            <ChatMessage.Content from="user" css={styles.root}>
              {pinnedContent}
            </ChatMessage.Content>
          </ChatMessage.Root>
        </div>
      ) : null}
    </>
  );
}
