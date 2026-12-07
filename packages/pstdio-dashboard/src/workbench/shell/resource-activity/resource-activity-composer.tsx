import { IconButton } from "@chakra-ui/react";
import type { ResourceRef } from "@pstdio/sdk/extensions";
import { Activity, AlertMessage, ScopedPopover as Popover, Portal, Tooltip } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Reply, X } from "lucide-react";
import { useRef, useState } from "react";
import type { WorkbenchCore } from "../../model";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";
import { useResourceActivityComposer } from "./use-resource-activity-composer";

export const ResourceActivityComposer = (props: {
  controller: ReturnType<typeof useResourceActivityComposer>;
  reply?: boolean;
  autoFocus?: boolean;
  onPosted?(): void;
}) => {
  const { controller, reply = false, autoFocus, onPosted } = props;
  const { draft, busy } = controller;
  const upload = useRef<HTMLInputElement>(null);
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
      <Activity.Composer
        autoFocus={autoFocus}
        variant="compact"
        value={draft.body}
        placeholder={reply ? "Leave a reply…" : "Leave a comment…"}
        submitLabel={reply ? "Submit reply" : "Submit comment"}
        disabled={busy}
        hasAttachments={draft.attachments.length > 0}
        onChange={(body) => controller.changeDraft({ ...draft, body, key: crypto.randomUUID() })}
        onSubmit={() => {
          if (!busy)
            void controller.publish().then((entry) => {
              if (entry) onPosted?.();
            });
        }}
        onAttach={() => upload.current?.click()}
        attachmentList={
          (controller.uploading || draft.attachments.length > 0) && (
            <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
              {controller.uploading && (
                <p
                  role="status"
                  className="dashboard-label-small"
                  style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}
                >
                  Uploading {controller.uploading}…
                </p>
              )}
              {draft.attachments.length > 0 && (
                <section
                  aria-label={reply ? "Reply attachments" : "Comment attachments"}
                  className="dashboard-row"
                  style={{ gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}
                >
                  {draft.attachments.map((file) => (
                    <div
                      key={file.id}
                      className="dashboard-row"
                      style={{ gap: "var(--pstdio-space-xs)", minWidth: 0, maxWidth: "100%" }}
                    >
                      <p
                        title={file.name}
                        className="dashboard-label-small"
                        style={{ fontWeight: 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                      >
                        {file.name}
                      </p>
                      <SdkButton
                        data-size="xs"
                        data-variant="ghost"
                        aria-label={`Remove ${file.name}`}
                        disabled={busy}
                        onClick={() =>
                          controller.changeDraft({
                            ...draft,
                            attachments: draft.attachments.filter((item) => item.id !== file.id),
                            key: crypto.randomUUID(),
                          })
                        }
                      >
                        <X />
                      </SdkButton>
                    </div>
                  ))}
                </section>
              )}
            </div>
          )
        }
      />
      {reply && controller.error && (
        <AlertMessage role="alert" status="error" title="Could not save reply" onClose={controller.clearError}>
          {controller.error}
        </AlertMessage>
      )}
      <input
        hidden
        multiple
        type="file"
        disabled={busy}
        ref={upload}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void controller.attach(files);
        }}
      />
    </div>
  );
};

// Shown on hover or focus of its comment, and kept visible while a reply is unsent.
const revealWithComment = {
  opacity: 0,
  "article:hover &, article:focus-within &, &[data-state=open], &[data-pending]": { opacity: 1 },
  "@media (hover: none)": { opacity: 1 },
};

/** Opens the thread's reply composer in a popover; the draft survives closing it. */
export const ResourceActivityReplyButton = (props: {
  workbench: WorkbenchCore;
  binding: ResourceActivityBinding;
  resource: ResourceRef;
  replyToId: string;
  onPublished(): Promise<unknown>;
}) => {
  const { workbench, binding, resource, replyToId, onPublished } = props;
  const composer = useResourceActivityComposer(workbench, binding, resource, { replyToId, onPublished });
  const [open, setOpen] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const pending = Boolean(composer.draft.body || composer.draft.attachments.length || composer.busy || composer.error);
  const label = pending ? "Continue reply" : "Reply";
  return (
    <Popover.Root
      open={open}
      lazyMount
      unmountOnExit
      positioning={{ placement: "bottom-end" }}
      initialFocusEl={() => content.current?.querySelector<HTMLElement>('[role="textbox"]') ?? null}
      // A reply that is still sending keeps its popover, so its result stays in view.
      // Trigger clicks reach only onOpenChange, so it refuses to close as well.
      onOpenChange={(details) => {
        if (details.open || !composer.busy) setOpen(details.open);
      }}
      onInteractOutside={(event) => {
        if (composer.busy) event.preventDefault();
      }}
      onEscapeKeyDown={(event) => {
        if (composer.busy) event.preventDefault();
      }}
    >
      <Tooltip content={label}>
        <Popover.Trigger asChild>
          <IconButton
            size="2xs"
            variant="ghost"
            aria-label={label}
            data-pending={pending || undefined}
            css={revealWithComment}
          >
            <Reply aria-hidden="true" style={{ width: "1em", height: "1em", flexShrink: 0 }} />
          </IconButton>
        </Popover.Trigger>
      </Tooltip>
      <Portal>
        <Popover.Positioner>
          <Popover.Content ref={content} aria-label="Reply" w="popover-panel" maxW="full" p="0" borderWidth="0">
            <ResourceActivityComposer controller={composer} reply autoFocus onPosted={() => setOpen(false)} />
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};
