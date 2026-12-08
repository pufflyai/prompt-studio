/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import {
  FileInput,
  FileInputDropzone,
  FileInputItem,
  FileInputItemRemove,
  FileInputList,
  FileInputTrigger,
} from "@ui-sdk/react/file-input";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/react/menu";
import { Textarea } from "@ui-sdk/react/textarea";
import { ArrowUp, FileText, Paperclip, Pause, Upload, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Alert } from "../../components/feedback";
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
  allowLocalFiles = false,
  allowQueue = false,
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
  allowLocalFiles?: boolean;
  allowQueue?: boolean;
  workspaceControls?: ReactNode;
  sessionControls?: ReactNode;
  onSend: (text: string, files: string[], uploads: File[]) => unknown;
  onStop?: () => void;
}) => {
  const [files, setFiles] = useState(initialFiles);
  const [uploads, setUploads] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();
  const composer = useRef<HTMLTextAreaElement>(null);
  const submission = useRef(false);
  const draftVersion = useRef(0);
  const canSend = Boolean(draft.trim() || files.length || uploads.length) && (!pending || allowQueue);

  const submit = async () => {
    if (!canSend || submission.current) return;
    const version = draftVersion.current;
    submission.current = true;
    setSubmitting(true);
    setError(undefined);
    try {
      await onSend(draft.trim(), files, uploads);
      if (version === draftVersion.current) onDraftChange("");
      setFiles((current) => current.filter((file) => !files.includes(file)));
      setUploads((current) => current.filter((file) => !uploads.includes(file)));
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : "Could not send message. Try again.");
    } finally {
      submission.current = false;
      setSubmitting(false);
    }
  };

  const messageField = (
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
      onChange={(event) => {
        draftVersion.current += 1;
        onDraftChange(event.currentTarget.value);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        void submit();
      }}
    />
  );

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
            const { submitter } = event.nativeEvent as SubmitEvent;
            if (submitter && submitter === submitter.ownerDocument.activeElement) composer.current?.focus();
            void submit();
          }}
        >
          {error && (
            <Alert
              tone="error"
              role="alert"
              end={
                <IconButton aria-label="Dismiss error" onClick={() => setError(undefined)}>
                  <X aria-hidden="true" />
                </IconButton>
              }
            >
              {error}
            </Alert>
          )}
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
          {allowLocalFiles ? (
            <FileInput value={uploads} onValueChange={setUploads} multiple>
              <FileInputDropzone css={{ display: "grid", gap: "var(--ui-spacing)" }}>
                {messageField}
                <div css={row}>
                  <IconButtonTooltip label="Upload files">
                    <FileInputTrigger type="button" aria-label="Upload files" className="pstdio-action-quiet">
                      <Upload aria-hidden="true" />
                    </FileInputTrigger>
                  </IconButtonTooltip>
                  <FileInputList css={row}>
                    <FileInputItem
                      css={row}
                      render={(props, { file }) => (
                        <div {...props}>
                          {file.name}
                          <IconButtonTooltip label={`Remove ${file.name}`}>
                            <FileInputItemRemove className="pstdio-action-quiet">
                              <X aria-hidden="true" />
                            </FileInputItemRemove>
                          </IconButtonTooltip>
                        </div>
                      )}
                    />
                  </FileInputList>
                </div>
              </FileInputDropzone>
            </FileInput>
          ) : (
            messageField
          )}
          <div css={[row, { flexWrap: "nowrap", justifyContent: "space-between" }]}>
            <div css={[row, { flexWrap: "nowrap", gap: "var(--ui-spacing)", minInlineSize: 0, overflowX: "auto" }]}>
              {availableFiles.length > 0 && (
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
                        <AttachmentChoice
                          key={file}
                          file={file}
                          onChoose={() => setFiles((items) => [...items, file])}
                        />
                      ))}
                    {files.length === availableFiles.length && (
                      <span css={{ display: "block", padding: "var(--ui-spacing)" }}>No more files to attach</span>
                    )}
                  </MenuContent>
                </Menu>
              )}
              {sessionControls}
            </div>
            <div css={row}>
              {pending && onStop && (
                <IconButton
                  type="button"
                  aria-label="Stop"
                  className="pstdio-action-quiet"
                  css={iconAction}
                  onClick={onStop}
                >
                  <Pause data-pstdio-icon="base" fill="currentColor" aria-hidden="true" />
                </IconButton>
              )}
              {(!pending || allowQueue) && (
                <IconButton
                  type="submit"
                  data-variant="solid"
                  aria-label={pending ? "Queue message" : "Send"}
                  css={{
                    minInlineSize: "var(--pstdio-space-2xl)",
                    blockSize: "var(--pstdio-space-2xl)",
                    padding: 0,
                    flexShrink: 0,
                    "&:disabled": { backgroundColor: "var(--ui-muted)", color: "var(--pstdio-fg-disabled)" },
                  }}
                  disabled={!canSend || submitting}
                >
                  <ArrowUp data-pstdio-icon="base" aria-hidden="true" />
                </IconButton>
              )}
            </div>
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
