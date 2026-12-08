/** @jsxImportSource @emotion/react */
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { Check, ChevronDown, Copy, FileText, Terminal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { IconButton } from "../../components/icon-button";
import { row } from "../../components/layout";
import { MarkdownView } from "../../rich-text-view";
import { type ChatSender, hasVisibleSender, MessageSender, MessageTime, validTimestamp } from "./chat-message-meta";
import { StickyPrompt } from "./chat-sticky-prompt";

export const fileName = (path: string) => path.split("/").at(-1) ?? path;

interface ChatTextMessage {
  text: string;
  sender?: ChatSender;
  createdAt?: number;
  delivery?: "sent" | "unsent";
}

export type ChatMessage =
  | (ChatTextMessage & { kind: "user"; files?: string[] })
  | (ChatTextMessage & { kind: "assistant" })
  | { kind: "tool"; name: string; output: string };

const CopyMessage = ({ text }: { text: string }) => {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <IconButton
      className="pstdio-action-quiet"
      aria-label={copied ? "Copied" : "Copy message"}
      css={{
        padding: 0,
        minInlineSize: "var(--pstdio-control-height-xs)",
        blockSize: "var(--pstdio-control-height-xs)",
      }}
      onClick={async (event) => {
        const body = event.currentTarget.closest("[data-chat-message]")?.querySelector("[data-message-text]");
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 1200);
        } catch {
          // Canvas frames may have clipboard permissions disabled. Select the text for native copy.
          const selection = window.getSelection();
          if (selection && body) selection.selectAllChildren(body);
        }
      }}
    >
      {copied ? <Check data-pstdio-icon="small" /> : <Copy data-pstdio-icon="small" />}
    </IconButton>
  );
};

const MessageActions = ({
  message,
  showActions,
  onOpenSession,
}: {
  message: ChatTextMessage;
  showActions: boolean;
  onOpenSession?: (id: string) => void;
}) => {
  const { sender, delivery, createdAt, text } = message;
  const unsent = showActions && delivery === "unsent";
  const relativeTime = showActions && !unsent && validTimestamp(createdAt) ? createdAt : undefined;
  const copy = showActions && Boolean(text.trim());
  if (!hasVisibleSender(sender) && !unsent && relativeTime === undefined && !copy) return null;
  return (
    <div
      css={[
        row,
        {
          minBlockSize: "var(--pstdio-control-height-xs)",
          gap: "var(--pstdio-space-xs)",
          color: "var(--ui-muted-foreground)",
          fontSize: "var(--pstdio-font-caption)",
        },
      ]}
    >
      <MessageSender sender={sender} onOpenSession={onOpenSession} />
      {unsent && <span>Not sent</span>}
      {(relativeTime !== undefined || copy) && (
        <div
          data-chat-message-actions=""
          css={[
            row,
            {
              opacity: 0,
              pointerEvents: "none",
              gap: "var(--pstdio-space-xs)",
              "@media (prefers-reduced-motion: no-preference)": { transition: "opacity 120ms ease" },
              "[data-chat-message]:is(:hover, :focus-within) &": { opacity: 1, pointerEvents: "auto" },
              "@media (hover: none)": { opacity: 1, pointerEvents: "auto" },
            },
          ]}
        >
          {relativeTime !== undefined && <MessageTime time={relativeTime} />}
          {copy && <CopyMessage text={text} />}
        </div>
      )}
    </div>
  );
};

const getMessageActions = (message: ChatTextMessage, showActions: boolean, onOpenSession?: (id: string) => void) => {
  const hasActions =
    showActions && (Boolean(message.text.trim()) || validTimestamp(message.createdAt) || message.delivery === "unsent");
  return hasActions || hasVisibleSender(message.sender) ? (
    <MessageActions message={message} showActions={showActions} onOpenSession={onOpenSession} />
  ) : null;
};

export const TranscriptItem = ({
  message,
  expanded,
  onExpand,
  showActions,
  onOpenSession,
}: {
  message: ChatMessage;
  expanded: boolean;
  onExpand: (open: boolean) => void;
  showActions: boolean;
  onOpenSession?: (id: string) => void;
}) => {
  if (message.kind === "tool") {
    return (
      <Collapsible open={expanded} onOpenChange={onExpand} css={{ paddingInline: "var(--pstdio-space-md)" }}>
        <CollapsibleTrigger
          className="pstdio-action-quiet"
          css={[
            {
              border: 0,
              justifyContent: "space-between",
              color: "var(--ui-muted-foreground)",
              width: "100%",
              textAlign: "start",
              cursor: "pointer",
              "&[data-open] .tool-chevron": { rotate: "180deg" },
            },
          ]}
        >
          <span css={row}>
            <Terminal data-pstdio-icon="base" aria-hidden="true" /> {message.name}
          </span>
          <span css={{ color: "var(--pstdio-fg-success)", marginInlineStart: "auto" }}>Completed</span>
          <ChevronDown className="tool-chevron" data-pstdio-icon="base" aria-hidden="true" />
        </CollapsibleTrigger>
        <CollapsiblePanel
          css={{
            backgroundColor: "var(--pstdio-surface-subtle)",
            gap: "var(--pstdio-space-xs)",
            padding: "var(--pstdio-space-md)",
            borderRadius: "var(--ui-radius)",
          }}
        >
          <pre css={{ margin: 0, whiteSpace: "pre-wrap" }}>{message.output}</pre>
        </CollapsiblePanel>
      </Collapsible>
    );
  }
  const actions = getMessageActions(message, showActions, onOpenSession);
  if (message.kind === "user") {
    return (
      <StickyPrompt expanded={expanded} onExpand={onExpand} actions={actions}>
        {!hasVisibleSender(message.sender) && <span data-slot="visually-hidden">You</span>}
        <p data-message-text css={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          {message.text}
        </p>
        {!!message.files?.length && (
          <ul
            aria-label="Message attachments"
            css={[row, { padding: 0, margin: "var(--pstdio-space-xs) 0 0", listStyle: "none" }]}
          >
            {message.files.map((file) => (
              <li key={file} title={file} css={row}>
                <FileText data-pstdio-icon="base" aria-hidden="true" /> {fileName(file)}
              </li>
            ))}
          </ul>
        )}
      </StickyPrompt>
    );
  }
  return (
    <div data-chat-message="assistant" css={{ paddingInline: "var(--pstdio-space-sm)" }}>
      <span data-slot="visually-hidden">Assistant</span>
      <div data-message-text>
        <MarkdownView text={message.text} />
      </div>
      {actions}
    </div>
  );
};
