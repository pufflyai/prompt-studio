import { Box, HStack, IconButton } from "@chakra-ui/react";
import { Activity, resolveIconComponent, Tooltip } from "@pstdio/ui";
import { useRef } from "react";
import { Files } from "./activity-files";
import type { ActivityViewProps } from "./activity-view";
import { ErrorMessage } from "./shared";

const Paperclip = resolveIconComponent("paperclip");

export function MessageComposer({ view, threadId }: { view: ActivityViewProps; threadId?: string }) {
  const { t, enabled, busy, drafts, onDraft, onSubmit, replyError, onFiles } = view;
  const picker = useRef<HTMLInputElement>(null);
  const id = threadId ?? "";
  const files = view.files[id] ?? [];
  const error = threadId && replyError?.threadId === threadId ? replyError.message : undefined;
  if (!enabled) return null;
  const add = (added: File[]) => {
    if (!busy && added.length) onFiles([...files, ...added], threadId);
  };
  const submit = (value: string) => {
    if (!busy) onSubmit(value, threadId);
  };
  const attachLabel = t("agents.attach", "Attach file");
  const attach = (
    <Tooltip content={attachLabel}>
      <IconButton
        type="button"
        size="xs"
        variant="ghost"
        aria-label={attachLabel}
        disabled={busy}
        onClick={() => picker.current?.click()}
      >
        {Paperclip && <Paperclip size={14} />}
      </IconButton>
    </Tooltip>
  );
  const attachments = files.length ? (
    <Files
      files={files}
      t={t}
      disabled={busy}
      onRemove={(index) =>
        onFiles(
          files.filter((_, i) => i !== index),
          threadId,
        )
      }
    />
  ) : undefined;
  return (
    <Box minW="0">
      <input
        type="file"
        hidden
        ref={picker}
        multiple
        onChange={(event) => {
          add(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = "";
        }}
      />
      <Box
        bg="bg"
        borderWidth={threadId ? "0" : "1px"}
        borderColor="border.subtle"
        borderRadius={threadId ? "0" : "xs"}
        shadow={threadId ? undefined : "xs"}
        px="sm"
        py="2xs"
        _focusWithin={{ bg: "color-mix(in srgb, var(--chakra-colors-bg), var(--chakra-colors-fg) 2%)" }}
        onPasteCapture={(event) => {
          const pasted = Array.from(event.clipboardData.files);
          if (!pasted.length) return;
          event.preventDefault();
          event.stopPropagation();
          add(pasted);
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("Files")) event.preventDefault();
        }}
        onDropCapture={(event) => {
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          event.stopPropagation();
          add(Array.from(event.dataTransfer.files));
        }}
      >
        {attachments}
        <HStack gap="2xs" align="end">
          {attach}
          <Activity.Composer
            variant="compact"
            minRows={1}
            py="0"
            bg="transparent"
            _focusWithin={{ bg: "transparent" }}
            borderWidth="0"
            flex="1"
            minW="0"
            value={drafts[id] ?? ""}
            disabled={busy}
            onChange={(value) => onDraft(value, threadId)}
            onSubmit={submit}
            hasAttachments={files.length > 0}
            placeholder={
              threadId
                ? t("agents.leaveReply", "Leave a reply…")
                : t("agents.messageSupervisor", "Message {{name}}…", { name: view.name })
            }
            submitLabel={threadId ? t("agents.sendReply", "Send reply") : t("agents.sendMessage", "Send message")}
          />
        </HStack>
      </Box>
      {error && (
        <Box px="sm">
          <ErrorMessage error={error} t={t} />
        </Box>
      )}
    </Box>
  );
}
