/** @jsxImportSource @emotion/react */
import { Button } from "@ui-sdk/react/button";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";

const availableHeight = "max(1.5rem, 70cqh - 2rem)";
const previewHeight = `min(6rem, ${availableHeight})`;
const expandedHeight = `min(20rem, ${availableHeight})`;

export const StickyPrompt = ({
  children,
  actions,
  expanded,
  onExpand,
}: {
  children: ReactNode;
  actions: ReactNode;
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
}) => {
  const id = useId();
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const preview = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  const open = overflows && expanded;

  useLayoutEffect(() => {
    const limit = preview.current;
    if (!body || !limit) return;
    const measure = () => setOverflows(body.offsetHeight > limit.offsetHeight + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    observer.observe(limit);
    measure();
    return () => observer.disconnect();
  }, [body]);

  const content = (
    <div ref={setBody} css={{ padding: "var(--pstdio-space-sm)" }}>
      {children}
    </div>
  );

  return (
    <div
      data-chat-message="user"
      css={{
        "--chat-prompt-surface": "var(--pstdio-chat-prompt-background, var(--pstdio-surface-subtle))",
        position: "relative",
        overflow: "hidden",
        borderRadius: "var(--ui-radius)",
        backgroundColor: "var(--chat-prompt-surface)",
      }}
    >
      <div
        ref={preview}
        aria-hidden="true"
        css={{ position: "absolute", blockSize: previewHeight, inlineSize: 0, visibility: "hidden" }}
      />
      {open ? (
        <ScrollArea css={{ border: 0, borderRadius: 0, minBlockSize: 0 }}>
          <ScrollAreaViewport
            id={id}
            aria-label="Full prompt"
            css={{ maxBlockSize: expandedHeight, "&:focus-visible": { outlineOffset: "var(--pstdio-focus-inset)" } }}
          >
            <ScrollAreaContent css={{ padding: 0 }}>{content}</ScrollAreaContent>
          </ScrollAreaViewport>
          <ScrollAreaScrollbar>
            <ScrollAreaThumb />
          </ScrollAreaScrollbar>
        </ScrollArea>
      ) : (
        <div id={id} css={{ maxBlockSize: previewHeight, overflow: "clip" }}>
          {content}
        </div>
      )}
      {(actions || overflows) && (
        <div
          css={{
            position: "relative",
            display: "flex",
            minBlockSize: "var(--pstdio-control-height-xs)",
            alignItems: "center",
            paddingInline: "var(--pstdio-space-sm)",
            paddingBlockEnd: "var(--pstdio-space-xs)",
            ...(overflows &&
              !open && {
                "&::before": {
                  content: '""',
                  position: "absolute",
                  insetInline: 0,
                  insetBlockEnd: "100%",
                  blockSize: "var(--pstdio-space-2xl)",
                  pointerEvents: "none",
                  background: "linear-gradient(to bottom, transparent, var(--chat-prompt-surface))",
                },
              }),
          }}
        >
          {actions}
          {overflows && (
            <Button
              type="button"
              data-variant="outline"
              aria-controls={id}
              aria-expanded={open}
              css={{
                marginInlineStart: actions ? "auto" : undefined,
                paddingInline: "var(--pstdio-space-xs)",
                minBlockSize: "var(--pstdio-control-height-xs)",
                blockSize: "auto",
                fontSize: "var(--pstdio-font-caption)",
              }}
              onClick={() => onExpand(!open)}
            >
              {open ? "Show less" : "Show more"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
