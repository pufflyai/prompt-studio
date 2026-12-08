/** @jsxImportSource @emotion/react */
import { Button } from "@ui-sdk/react/button";
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaThumb, ScrollAreaViewport } from "@ui-sdk/react/scroll-area";
import { X } from "lucide-react";
import { type Dispatch, type ReactNode, type SetStateAction, useLayoutEffect, useRef, useState } from "react";
import { IconButton } from "../../components/icon-button";
import { row, stack, well } from "../../components/layout";
import { ChatComposer } from "./chat-composer";
import { fileName } from "./chat-transcript";

export interface QueuedChatMessage<Settings = undefined> {
  id: string;
  text: string;
  files?: readonly string[];
  settings?: Settings;
}

type Submit<Settings> = (text: string, files: string[], uploads: File[], settings: Settings | undefined) => unknown;

interface ChatQueueProps<Settings> {
  messages: readonly QueuedChatMessage<Settings>[];
  editingId?: string;
  onEditingChange: Dispatch<SetStateAction<string | undefined>>;
  onFocusDraft?: () => void;
  availableFiles?: readonly string[];
  allowLocalFiles?: boolean;
  sessionControls?: (value: Settings | undefined, onChange: (value: Settings) => void, disabled: boolean) => ReactNode;
  /** Reject if the saved item was consumed or changed before the update takes effect. */
  onEdit: (id: string, ...args: Parameters<Submit<Settings>>) => unknown;
  onCreate: Submit<Settings>;
  onRemove: (id: string) => void;
}

const QueueEditor = <Settings,>({
  message,
  active,
  dequeued,
  availableFiles,
  allowLocalFiles,
  sessionControls,
  onSend,
  onCancel,
}: {
  message: QueuedChatMessage<Settings>;
  active: boolean;
  dequeued: boolean;
  availableFiles: ChatQueueProps<Settings>["availableFiles"];
  allowLocalFiles: boolean | undefined;
  sessionControls: ChatQueueProps<Settings>["sessionControls"];
  onSend: Submit<Settings>;
  onCancel: () => void;
}) => {
  const [draft, setDraft] = useState(message.text);
  const [settings, setSettings] = useState(message.settings);
  return (
    <div hidden={!active}>
      <ChatComposer
        draft={draft}
        onDraftChange={setDraft}
        initialFiles={message.files ? [...message.files] : undefined}
        availableFiles={availableFiles}
        allowLocalFiles={allowLocalFiles}
        sessionControls={(disabled) => sessionControls?.(settings, setSettings, disabled)}
        editActions={{ active, onCancel, submitLabel: dequeued ? "Create new queue item" : "Update" }}
        onSend={(text, files, uploads) => onSend(text, files, uploads, settings)}
      />
      {dequeued && <div role="status">The agent started this message. Your edit can be sent separately.</div>}
    </div>
  );
};

export const ChatQueue = <Settings,>({
  messages,
  editingId,
  onEditingChange,
  onFocusDraft,
  availableFiles,
  allowLocalFiles,
  sessionControls,
  onEdit,
  onCreate,
  onRemove,
}: ChatQueueProps<Settings>) => {
  const [drafts, setDrafts] = useState<QueuedChatMessage<Settings>[]>([]);
  const latestEditing = useRef(editingId);
  useLayoutEffect(() => {
    latestEditing.current = editingId;
  }, [editingId]);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const queued = new Set(messages.map(({ id }) => id));
  const rows = [...messages, ...drafts.filter(({ id }) => !queued.has(id))];
  if (!rows.length) return null;

  const discard = (id: string) => {
    setDrafts((current) => current.filter((entry) => entry.id !== id));
    if (latestEditing.current !== id) return;
    onEditingChange((current) => (current === id ? undefined : current));
    requestAnimationFrame(() => {
      if (latestEditing.current !== undefined) return;
      const button = buttons.current.get(id) ?? buttons.current.values().next().value;
      if (button) button.focus();
      else onFocusDraft?.();
    });
  };

  return (
    <ScrollArea css={{ border: 0 }}>
      <ScrollAreaViewport css={{ maxBlockSize: "188px" }}>
        <ul
          aria-label="Queued messages"
          css={[stack, { listStyle: "none", padding: "var(--pstdio-space-xs) var(--pstdio-space-md)", margin: 0 }]}
        >
          {rows.map((message) => {
            const { id } = message;
            const active = editingId === id;
            const draft = drafts.find((entry) => entry.id === id);
            const dequeued = !queued.has(id);
            return (
              <li
                key={id}
                css={[
                  well,
                  stack,
                  {
                    padding: "var(--pstdio-space-xs)",
                    "& [data-queue-remove]": { opacity: 0 },
                    "&:is(:hover, :focus-within) [data-queue-remove]": { opacity: 1 },
                    "@media (hover: none)": { "& [data-queue-remove]": { opacity: 1 } },
                  },
                ]}
              >
                <div hidden={active}>
                  <div css={[row, { justifyContent: "space-between", flexWrap: "nowrap" }]}>
                    <Button
                      ref={(node) => {
                        if (node) buttons.current.set(id, node);
                        else buttons.current.delete(id);
                      }}
                      className="pstdio-action-quiet"
                      aria-label={`Edit queued message: ${message.text || "Attachments"}`}
                      css={{ flex: 1, minInlineSize: 0, justifyContent: "start", blockSize: "auto" }}
                      onClick={() => {
                        if (!draft) setDrafts((current) => [...current, message]);
                        onEditingChange(id);
                      }}
                    >
                      <span css={{ textAlign: "start", overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
                        {message.text || "Attachments"}
                        {!!message.files?.length && (
                          <small css={{ display: "block" }}>{message.files.map(fileName).join(", ")}</small>
                        )}
                      </span>
                    </Button>
                    <IconButton
                      data-queue-remove=""
                      className="pstdio-action-quiet"
                      aria-label="Remove queued message"
                      onClick={() => {
                        if (!dequeued) onRemove(id);
                        discard(id);
                      }}
                    >
                      <X aria-hidden="true" />
                    </IconButton>
                  </div>
                </div>
                {draft && (
                  <QueueEditor
                    message={draft}
                    active={active}
                    dequeued={dequeued}
                    availableFiles={availableFiles}
                    allowLocalFiles={allowLocalFiles}
                    sessionControls={sessionControls}
                    onCancel={() => discard(id)}
                    onSend={async (...args) => {
                      if (dequeued) await onCreate(...args);
                      else await onEdit(id, ...args);
                      discard(id);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar>
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  );
};
