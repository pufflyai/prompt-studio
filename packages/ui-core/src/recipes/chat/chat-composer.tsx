/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Textarea } from "@ui-sdk/react/textarea";
import { ArrowUp, Pause, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Alert } from "../../components/feedback";
import { IconButton } from "../../components/icon-button";
import { row } from "../../components/layout";
import { FileSelector } from "../file-browser/file-selector";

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
          <FileSelector
            label="Attach a file"
            compact
            local={allowLocalFiles ? { value: uploads, onChange: setUploads, multiple: true } : undefined}
            workspace={
              availableFiles.length || files.length
                ? { paths: availableFiles, value: files, onChange: setFiles }
                : undefined
            }
          >
            {({ trigger, selection }) => (
              <>
                {selection}
                {messageField}
                <div css={[row, { flexWrap: "nowrap", justifyContent: "space-between" }]}>
                  <div
                    css={[row, { flexWrap: "nowrap", gap: "var(--ui-spacing)", minInlineSize: 0, overflowX: "auto" }]}
                  >
                    {trigger}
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
              </>
            )}
          </FileSelector>
        </form>
      </div>
    </div>
  );
};

export const ComposerToolbar = ({ children }: { children: ReactNode }) => (
  <div css={[row, { gap: "var(--ui-spacing)", paddingInline: "var(--ui-spacing)" }]}>{children}</div>
);
