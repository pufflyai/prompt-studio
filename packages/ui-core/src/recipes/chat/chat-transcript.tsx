/** @jsxImportSource @emotion/react */
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { Check, ChevronDown, Copy, FileText, Terminal } from "lucide-react";
import { useState } from "react";
import { IconButton } from "../../components/icon-button";
import { row, stack } from "../../components/layout";
import { MarkdownView } from "../../rich-text-view";

export const fileName = (path: string) => path.split("/").at(-1) ?? path;

export type ChatMessage =
  | { kind: "user"; text: string; files?: string[]; createdAt?: number }
  | { kind: "assistant"; text: string; createdAt?: number }
  | { kind: "tool"; name: string; output: string };

const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

const MessageActions = ({ text, createdAt }: { text: string; createdAt?: number }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div
      css={[
        row,
        {
          minHeight: "var(--pstdio-control-height-xs)",
          gap: "var(--pstdio-space-xs)",
          color: "var(--ui-muted-foreground)",
          fontSize: "var(--pstdio-font-caption)",
        },
      ]}
    >
      {createdAt !== undefined && <time dateTime={new Date(createdAt).toISOString()}>{time.format(createdAt)}</time>}
      <IconButton
        className="pstdio-action-quiet"
        aria-label={copied ? "Copied" : "Copy message"}
        css={{
          opacity: 0,
          padding: 0,
          minInlineSize: "var(--pstdio-control-height-xs)",
          blockSize: "var(--pstdio-control-height-xs)",
          "[data-chat-message]:is(:hover, :focus-within) &": { opacity: 1 },
        }}
        onBlur={() => setCopied(false)}
        onClick={async (event) => {
          const body = event.currentTarget.closest("[data-chat-message]")?.querySelector("[data-message-text]");
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
          } catch {
            // Canvas frames may have clipboard permissions disabled. Select the text for native copy.
            const selection = window.getSelection();
            if (selection && body) selection.selectAllChildren(body);
          }
        }}
      >
        {copied ? <Check /> : <Copy />}
      </IconButton>
    </div>
  );
};

export const TranscriptItem = ({
  message,
  expanded,
  onExpand,
}: {
  message: ChatMessage;
  expanded: boolean;
  onExpand: (open: boolean) => void;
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
  if (message.kind === "user") {
    return (
      <div
        data-chat-message="user"
        css={[
          stack,
          {
            gap: "var(--pstdio-space-xs)",
            padding: "var(--pstdio-space-md)",
            borderRadius: "var(--ui-radius)",
            backgroundColor: "var(--pstdio-surface-subtle)",
          },
        ]}
      >
        <span data-slot="visually-hidden">You</span>
        <p data-message-text css={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          {message.text}
        </p>
        {!!message.files?.length && (
          <ul aria-label="Message attachments" css={[row, { padding: 0, margin: 0, listStyle: "none" }]}>
            {message.files.map((file) => (
              <li key={file} title={file} css={row}>
                <FileText data-pstdio-icon="base" aria-hidden="true" /> {fileName(file)}
              </li>
            ))}
          </ul>
        )}
        <MessageActions text={message.text} createdAt={message.createdAt} />
      </div>
    );
  }
  return (
    <div
      data-chat-message="assistant"
      css={{ paddingInline: "var(--pstdio-space-md)", "&:not(:hover):not(:focus-within) time": { opacity: 0 } }}
    >
      <span data-slot="visually-hidden">Assistant</span>
      <div data-message-text>
        <MarkdownView text={message.text} />
      </div>
      <MessageActions text={message.text} createdAt={message.createdAt} />
    </div>
  );
};
