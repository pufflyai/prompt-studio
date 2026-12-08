/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { isComposing } from "@ui-sdk/core";
import { Button } from "@ui-sdk/react/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Textarea } from "@ui-sdk/react/textarea";
import { ArrowUp, History, Pause, X } from "lucide-react";
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { Alert } from "../../components/feedback";
import { IconButton, IconButtonTooltip } from "../../components/icon-button";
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
  promptHistory = [],
  editActions,
  inputRef,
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
  /** Most recent prompts first. Arrow Up in an empty draft enters history. */
  promptHistory?: readonly string[];
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  editActions?: { active: boolean; submitLabel: string; onCancel: () => void };
  workspaceControls?: ReactNode;
  sessionControls?: ReactNode | ((disabled: boolean) => ReactNode);
  onSend: (text: string, files: string[], uploads: File[]) => unknown;
  onStop?: () => void;
}) => {
  const [files, setFiles] = useState(initialFiles);
  const [uploads, setUploads] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();
  const localInput = useRef<HTMLTextAreaElement>(null);
  const composer = inputRef ?? localInput;
  const submission = useRef(false);
  const draftVersion = useRef(0);
  const historyIndex = useRef<number | null>(null);
  const editing = editActions?.active;
  const editPending = Boolean(editActions && submitting);
  useLayoutEffect(() => {
    if (editing) composer.current?.focus();
  }, [composer, editing]);

  const canSend = Boolean(draft.trim() || files.length || uploads.length) && (!pending || allowQueue);

  const changeDraft = (value: string) => {
    draftVersion.current += 1;
    onDraftChange(value);
  };

  const recallPrompt = (index: number) => {
    historyIndex.current = index < 0 ? null : index;
    changeDraft(promptHistory[index] ?? "");
  };

  const submit = async () => {
    if (!canSend || submission.current) return;
    const version = draftVersion.current;
    submission.current = true;
    setSubmitting(true);
    setError(undefined);
    try {
      await onSend(draft.trim(), files, uploads);
      if (version === draftVersion.current) {
        historyIndex.current = null;
        onDraftChange("");
      }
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
      aria-label={editActions ? "Queued message" : "Message"}
      readOnly={editPending}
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
        historyIndex.current = null;
        changeDraft(event.currentTarget.value);
      }}
      onKeyDown={(event) => {
        if (editActions || isComposing(event.nativeEvent)) return;
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          void submit();
          return;
        }
        if (!promptHistory.length || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const index = historyIndex.current;
        const browsing = index !== null && promptHistory[index] === draft;
        if (event.key === "ArrowUp" && (!draft || browsing)) {
          event.preventDefault();
          recallPrompt(Math.min((browsing ? index : -1) + 1, promptHistory.length - 1));
        }
        if (event.key === "ArrowDown" && browsing) {
          event.preventDefault();
          recallPrompt(index - 1);
        }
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
          onKeyDown={(event) => {
            if (!editActions || submitting || event.defaultPrevented || isComposing(event.nativeEvent)) return;
            if (event.key !== "Escape") return;
            event.stopPropagation();
            editActions.onCancel();
          }}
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
            disabled={editPending}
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
                    {promptHistory.length > 0 && (
                      <Menu>
                        <IconButtonTooltip label="Recent prompts">
                          <MenuTrigger className="pstdio-action-quiet">
                            <History aria-hidden="true" />
                          </MenuTrigger>
                        </IconButtonTooltip>
                        <MenuContent side="top" finalFocus={() => composer.current}>
                          {promptHistory.map((prompt, index) => (
                            <MenuItem key={index} label={prompt} onSelect={() => recallPrompt(index)}>
                              <span css={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {prompt}
                              </span>
                            </MenuItem>
                          ))}
                        </MenuContent>
                      </Menu>
                    )}
                    {typeof sessionControls === "function" ? sessionControls(editPending) : sessionControls}
                  </div>
                  <div css={row}>
                    {editActions && (
                      <>
                        <Button type="button" disabled={submitting} onClick={editActions.onCancel}>
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          data-variant="solid"
                          aria-busy={submitting}
                          disabled={!canSend || submitting}
                        >
                          {editActions.submitLabel}
                        </Button>
                      </>
                    )}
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
                    {!editActions && (!pending || allowQueue) && (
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
