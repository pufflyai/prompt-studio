/** @jsxImportSource @emotion/react */
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@pstdio/ui-core/components";
import { MarkdownView } from "@pstdio/ui-core/rich-text-view";
import { ChevronDown, FileText, Terminal } from "lucide-react";
import { row, stack } from "./layout";

export const fixtureFiles = ["documentation/release-notes.md", "packages/ui-core/src/theme.ts"];
export const fileName = (path: string) => path.split("/").at(-1) ?? path;

export type ChatMessage =
  | { kind: "user"; text: string; files?: string[] }
  | { kind: "assistant"; text: string }
  | { kind: "tool"; name: string; output: string };

export const conversation: ChatMessage[] = [
  { kind: "user", text: "Review the release note and call out any package risks.", files: [fixtureFiles[0]] },
  {
    kind: "assistant",
    text: "I’ll check the theme mapping and look for keyboard regressions in the interactive controls.",
  },
  {
    kind: "tool",
    name: "preview-check",
    output: "✓ Theme variables resolved\n✓ Keyboard focus visible\n✓ Collection filters and view selection respond",
  },
  {
    kind: "assistant",
    text: "**Two checks before publishing**\n\n1. Confirm custom themes preserve foreground contrast.\n2. Verify keyboard focus in menus and dialogs.",
  },
  { kind: "user", text: "Add the notes to the package handoff." },
  { kind: "assistant", text: "Done. The handoff includes both checks, and the workspace changes are ready to review." },
];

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
        css={[
          stack,
          {
            padding: "var(--pstdio-space-md)",
            borderRadius: "var(--ui-radius)",
            backgroundColor: "var(--pstdio-surface-subtle)",
          },
        ]}
      >
        <span data-slot="visually-hidden">You</span>
        <p css={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{message.text}</p>
        {!!message.files?.length && (
          <ul aria-label="Message attachments" css={[row, { padding: 0, margin: 0, listStyle: "none" }]}>
            {message.files.map((file) => (
              <li key={file} title={file} css={row}>
                <FileText data-pstdio-icon="base" aria-hidden="true" /> {fileName(file)}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  return (
    <div css={{ paddingInline: "var(--pstdio-space-md)" }}>
      <span data-slot="visually-hidden">Assistant</span>
      <MarkdownView text={message.text} />
    </div>
  );
};
