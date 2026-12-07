import type { ResourceRef } from "@pstdio/sdk/extensions";
import { Activity, AlertMessage, Tooltip, useScopedPopover } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Reply, X } from "lucide-react";
import { useRef } from "react";
import type { WorkbenchCore } from "../../model";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";
import { useResourceActivityComposer } from "./use-resource-activity-composer";
import "./activity-compose-popover.css";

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
  const { popover, contentRef } = useScopedPopover();
  const pending = Boolean(composer.draft.body || composer.draft.attachments.length || composer.busy || composer.error);
  const label = pending ? "Continue reply" : "Reply";
  return (
    <Popover
      {...popover}
      dismissible={!composer.busy}
      onOpenChange={(open, details) => {
        // A reply that is still sending keeps its result in view.
        if (!open && composer.busy) details.cancel();
        else popover.onOpenChange(open);
      }}
    >
      <Tooltip content={label} disabled={popover.open}>
        <PopoverTrigger
          render={
            <SdkButton
              data-dashboard-icon-button=""
              data-size="xs"
              data-variant="ghost"
              aria-label={label}
              data-pending={pending || undefined}
              className="workbench-reply-action"
            >
              <Reply aria-hidden="true" style={{ width: "1em", height: "1em", flexShrink: 0 }} />
            </SdkButton>
          }
        />
      </Tooltip>
      <PopoverContent
        ref={contentRef}
        aria-label="Reply"
        className="workbench-activity-compose-popover"
        side="bottom"
        align="end"
        initialFocus={() => contentRef.current?.querySelector<HTMLElement>('[role="textbox"]') ?? null}
      >
        <ResourceActivityComposer controller={composer} reply autoFocus onPosted={() => popover.onOpenChange(false)} />
      </PopoverContent>
    </Popover>
  );
};
