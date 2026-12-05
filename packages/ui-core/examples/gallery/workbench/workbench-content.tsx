/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  Input,
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
  Textarea,
} from "@pstdio/ui-core/components";
import { RichTextEditor } from "@pstdio/ui-core/rich-text";
import { EventTimeline } from "@pstdio/ui-core/timeline";
import { ArrowUp, Play, Trash2 } from "lucide-react";
import { type ReactNode, type RefObject, useState } from "react";
import { ChatMessageList } from "../chat-message-list";
import { WorkspaceBar } from "../chat-session-controls";
import type { ChatMessage } from "../chat-transcript";
import { muted } from "../layout";
import type { Resource } from "./workbench-model";
import { compactIcon, documentBody, scroll, sectionHeader, spacer } from "./workbench-styles";

const view = css({ display: "grid", gridTemplateRows: "auto minmax(0, 1fr)", minBlockSize: 0, blockSize: "100%" });
const sessionView = css(view, { gridTemplateRows: "minmax(0, 1fr) auto" });
const composer = css({
  display: "grid",
  padding: "var(--pstdio-space-sm)",
  gap: "var(--pstdio-space-xs)",
  borderBlockStart: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
});
const output = css({
  padding: "var(--pstdio-space-md)",
  fontFamily: "var(--pstdio-font-mono)",
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
});

export const WorkbenchScroll = ({ children, label }: { children: ReactNode; label: string }) => (
  <ScrollArea css={scroll}>
    <ScrollAreaViewport aria-label={label}>
      <ScrollAreaContent css={{ padding: 0 }}>{children}</ScrollAreaContent>
    </ScrollAreaViewport>
    <ScrollAreaScrollbar>
      <ScrollAreaThumb />
    </ScrollAreaScrollbar>
  </ScrollArea>
);

export const NoteView = ({
  resource,
  onChange,
  onOpenChecklist,
  onTitleChange,
}: {
  resource: Resource;
  onChange: (text: string) => void;
  onOpenChecklist: () => void;
  onTitleChange?: (title: string) => void;
}) => (
  <WorkbenchScroll label={`${resource.title} content`}>
    <div css={documentBody}>
      {onTitleChange && (
        <Input
          aria-label="Note title"
          value={resource.title === "Untitled note" ? "" : resource.title}
          placeholder="Untitled note"
          onChange={(event) => onTitleChange(event.currentTarget.value)}
        />
      )}
      <RichTextEditor label={resource.title} value={resource.text ?? ""} onChange={onChange} />
      {resource.id === "release" && (
        <Button data-variant="ghost" css={{ justifySelf: "start" }} onClick={onOpenChecklist}>
          Open release checklist in Side
        </Button>
      )}
    </div>
  </WorkbenchScroll>
);

export const initialMessages: ChatMessage[] = [
  { kind: "user", text: "Review the UI Core release notes and flag anything that needs a final check." },
  {
    kind: "assistant",
    text: "The release notes are ready to review. Verify keyboard navigation and run the theme checks before publishing.",
  },
];

interface SessionComposerProps {
  draft: RefObject<string>;
  onSend: (text: string) => void;
}

const SessionComposer = ({ draft, onSend }: SessionComposerProps) => {
  const [value, setValue] = useState(() => draft.current);
  const update = (text: string) => {
    draft.current = text;
    setValue(text);
  };
  const submit = () => {
    if (!value.trim()) return;
    onSend(value.trim());
    update("");
  };
  return (
    <form
      css={composer}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <WorkspaceBar />
      <Textarea
        aria-label="Message"
        placeholder="Ask about the release…"
        rows={2}
        value={value}
        onChange={(event) => update(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          submit();
        }}
      />
      <IconButton
        type="submit"
        aria-label="Send message"
        data-variant="solid"
        disabled={!value.trim()}
        css={{ justifySelf: "end" }}
      >
        <ArrowUp aria-hidden="true" />
      </IconButton>
    </form>
  );
};

export const SessionView = ({ draft, messages, onSend }: SessionComposerProps & { messages: ChatMessage[] }) => (
  <div css={sessionView}>
    <ChatMessageList label="Review conversation" messages={messages} />
    <SessionComposer draft={draft} onSend={onSend} />
  </div>
);

export const ActivityView = ({ now }: { now: number }) => (
  <WorkbenchScroll label="Review history">
    <div css={documentBody}>
      <EventTimeline
        label="Release activity"
        now={now}
        events={[
          { id: "created", time: now - 60 * 60_000, title: "Jordan opened the release review" },
          { id: "note", time: now - 38 * 60_000, title: "Release notes were updated" },
          { id: "checks", time: now - 5 * 60_000, title: "Theme and keyboard checks passed" },
        ]}
      />
    </div>
  </WorkbenchScroll>
);

export const OutputView = ({ lines, onRun, onClear }: { lines: string[]; onRun: () => void; onClear: () => void }) => (
  <div css={view}>
    <div css={sectionHeader}>
      <span>Validation</span>
      <Badge tone="outline">Preview</Badge>
      <div css={spacer} />
      <IconButton className="pstdio-action-quiet" css={compactIcon} aria-label="Run checks" onClick={onRun}>
        <Play aria-hidden="true" />
      </IconButton>
      <IconButton className="pstdio-action-quiet" css={compactIcon} aria-label="Clear output" onClick={onClear}>
        <Trash2 aria-hidden="true" />
      </IconButton>
    </div>
    <WorkbenchScroll label="Validation output">
      {lines.length ? (
        <pre css={output} aria-live="polite">
          {lines.join("\n")}
        </pre>
      ) : (
        <EmptyState css={muted}>No output yet.</EmptyState>
      )}
    </WorkbenchScroll>
  </div>
);
