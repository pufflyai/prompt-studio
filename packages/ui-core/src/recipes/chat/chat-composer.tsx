/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/react/menu";
import { Textarea } from "@ui-sdk/react/textarea";
import { ArrowUp, FileText, Paperclip, Pause, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { IconButton, IconButtonTooltip } from "../../components/icon-button";
import { row } from "../../components/layout";
import { fileName } from "./chat-transcript";

const separator = "var(--pstdio-border-width) solid var(--pstdio-border-subtle)";
const chatContent = css({
  boxSizing: "border-box",
  inlineSize: "100%",
  maxInlineSize: "var(--pstdio-content-width)",
  marginInline: "auto",
  paddingInline: "var(--pstdio-space-md)",
});
const editor = css({
  display: "grid",
  padding: "var(--pstdio-space-md)",
  borderRadius: "var(--ui-radius)",
  backgroundColor: "var(--ui-background)",
  gap: "var(--ui-spacing)",
  "&:focus-within": {
    outline: "var(--pstdio-focus-width) solid var(--ui-ring)",
    outlineOffset: "var(--pstdio-focus-inset)",
  },
});
const iconAction = css({ paddingInline: 0, minInlineSize: "var(--pstdio-space-2xl)" });

export const ChatComposer = ({
  draft,
  onDraftChange,
  initialFiles = [],
  availableFiles = [],
  pending = false,
  workspaceControls,
  sessionControls,
  onSend,
  onStop,
}: {
  draft: string;
  onDraftChange: (text: string) => void;
  initialFiles?: string[];
  availableFiles?: readonly string[];
  pending?: boolean;
  workspaceControls?: ReactNode;
  sessionControls?: ReactNode;
  onSend: (text: string, files: string[]) => void;
  onStop?: () => void;
}) => {
  const [files, setFiles] = useState(initialFiles);
  const composer = useRef<HTMLTextAreaElement>(null);
  const submit = () => {
    const text = draft.trim();
    if (!text || pending) return;
    onSend(text, files);
    onDraftChange("");
    setFiles([]);
    composer.current?.focus();
  };

  return (
    <div css={[chatContent, { paddingBlockEnd: "var(--pstdio-space-md)" }]}>
      <div
        css={{
          borderRadius: "var(--ui-radius)",
          backgroundColor: "var(--pstdio-sidebar-background)",
          padding: "var(--ui-spacing)",
        }}
      >
        {workspaceControls}
        <form
          css={editor}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {!!files.length && (
            <ul aria-label="Draft attachments" css={[row, { padding: 0, margin: 0, listStyle: "none" }]}>
              {files.map((file) => (
                <li
                  key={file}
                  title={file}
                  css={[
                    row,
                    {
                      border: separator,
                      borderRadius: "var(--ui-radius)",
                      paddingInlineStart: "var(--ui-spacing)",
                    },
                  ]}
                >
                  <FileText data-pstdio-icon="base" aria-hidden="true" />
                  {fileName(file)}
                  <IconButton
                    type="button"
                    aria-label={`Remove ${fileName(file)}`}
                    className="pstdio-action-quiet"
                    css={iconAction}
                    onClick={() => setFiles((items) => items.filter((item) => item !== file))}
                  >
                    <X aria-hidden="true" />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
          <Textarea
            ref={composer}
            aria-label="Message"
            rows={1}
            placeholder="Reply to the agent..."
            value={draft}
            css={{
              width: "100%",
              border: 0,
              background: "transparent",
              padding: "var(--ui-spacing)",
              minHeight: "var(--pstdio-control-height-compact)",
              maxHeight: "10rem",
              fieldSizing: "content",
              resize: "none",
              boxShadow: "none",
              font: "inherit",
              "&:focus-visible": { outline: "none" },
            }}
            onChange={(event) => onDraftChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              submit();
            }}
          />
          <div css={[row, { flexWrap: "nowrap", justifyContent: "space-between" }]}>
            <div css={[row, { flexWrap: "nowrap", gap: "var(--ui-spacing)", minInlineSize: 0, overflowX: "auto" }]}>
              <Menu>
                <IconButtonTooltip label="Attach a file">
                  <MenuTrigger className="pstdio-action-quiet" css={iconAction}>
                    <Paperclip aria-hidden="true" />
                  </MenuTrigger>
                </IconButtonTooltip>
                <MenuContent>
                  {availableFiles
                    .filter((file) => !files.includes(file))
                    .map((file) => (
                      <AttachmentChoice key={file} file={file} onChoose={() => setFiles((items) => [...items, file])} />
                    ))}
                  {files.length === availableFiles.length && (
                    <span css={{ display: "block", padding: "var(--ui-spacing)" }}>No more files to attach</span>
                  )}
                </MenuContent>
              </Menu>
              {sessionControls}
            </div>
            {pending ? (
              <IconButton
                type="button"
                aria-label="Stop"
                className="pstdio-action-quiet"
                css={iconAction}
                onClick={onStop}
              >
                <Pause data-pstdio-icon="base" fill="currentColor" aria-hidden="true" />
              </IconButton>
            ) : (
              <IconButton
                type="submit"
                data-variant="solid"
                aria-label="Send"
                css={{
                  minInlineSize: "var(--pstdio-space-2xl)",
                  blockSize: "var(--pstdio-space-2xl)",
                  padding: 0,
                  flexShrink: 0,
                  "&:disabled": { backgroundColor: "var(--ui-muted)", color: "var(--pstdio-fg-disabled)" },
                }}
                disabled={!draft.trim()}
              >
                <ArrowUp data-pstdio-icon="base" aria-hidden="true" />
              </IconButton>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};

const AttachmentChoice = ({ file, onChoose }: { file: string; onChoose: () => void }) => (
  <MenuItem value={file} onSelect={onChoose}>
    <MenuItemIcon>
      <FileText aria-hidden="true" />
    </MenuItemIcon>
    {fileName(file)}
  </MenuItem>
);

export const ComposerToolbar = ({ children }: { children: ReactNode }) => (
  <div css={[row, { gap: "var(--ui-spacing)", paddingInline: "var(--ui-spacing)" }]}>{children}</div>
);
