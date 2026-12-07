/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import {
  IconButton,
  IconButtonTooltip,
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuTrigger,
  Textarea,
} from "@pstdio/ui-core/components";
import { ArrowUp, FileText, Paperclip, Pause, X } from "lucide-react";
import { useRef, useState } from "react";
import { SessionChoice, WorkspaceBar } from "./chat-session-controls";
import { fileName, fixtureFiles } from "./chat-transcript";
import { row } from "./layout";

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
  pending,
  onSend,
  onStop,
}: {
  pending: boolean;
  onSend: (text: string, files: string[]) => void;
  onStop: () => void;
}) => {
  const [draft, setDraft] = useState("Summarize the remaining risks");
  const [files, setFiles] = useState([fixtureFiles[0]]);
  const [agent, setAgent] = useState("Codex");
  const [mode, setMode] = useState("Review");
  const composer = useRef<HTMLTextAreaElement>(null);
  const submit = () => {
    const text = draft.trim();
    if (!text || pending) return;
    onSend(text, files);
    setDraft("");
    setFiles([]);
    composer.current?.focus();
  };

  return (
    <div css={[chatContent, { paddingBlockEnd: "var(--pstdio-space-md)" }]}>
      <div
        css={{
          borderRadius: "var(--ui-radius)",
          backgroundColor: "var(--pstdio-surface-subtle)",
          padding: "var(--ui-spacing)",
        }}
      >
        <WorkspaceBar />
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
            rows={2}
            placeholder="Ask about this release…"
            value={draft}
            css={{
              width: "100%",
              border: 0,
              background: "transparent",
              padding: "var(--ui-spacing)",
              minHeight: "var(--pstdio-composer-min-height)",
              maxHeight: "var(--pstdio-panel-min-height)",
              "&:focus-visible": { outline: "none" },
            }}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              submit();
            }}
          />
          <div css={[row, { flexWrap: "nowrap", justifyContent: "space-between" }]}>
            <div css={[row, { gap: "var(--ui-spacing)" }]}>
              <Menu>
                <IconButtonTooltip label="Attach a file">
                  <MenuTrigger className="pstdio-action-quiet" css={iconAction}>
                    <Paperclip aria-hidden="true" />
                  </MenuTrigger>
                </IconButtonTooltip>
                <MenuContent>
                  {fixtureFiles
                    .filter((file) => !files.includes(file))
                    .map((file) => (
                      <AttachmentChoice key={file} file={file} onChoose={() => setFiles((items) => [...items, file])} />
                    ))}
                  {files.length === fixtureFiles.length && (
                    <span css={{ display: "block", padding: "var(--ui-spacing)" }}>All sample files attached</span>
                  )}
                </MenuContent>
              </Menu>
              <SessionChoice label="Agent" outlined value={agent} options={["Codex", "Claude"]} onChange={setAgent} />
              <SessionChoice label="Mode" value={mode} options={["Review", "Implement", "Plan"]} onChange={setMode} />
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
