import type { ChatAttachment } from "@pstdio/sdk/extensions";
import { ResourceBadge, Tooltip, useUiPortalContainer } from "@pstdio/ui";
import { AttachmentList } from "@pstdio/ui/chat-ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Paperclip, X } from "lucide-react";
import { useState } from "react";
import type { ChatSession } from "../../extension-host/contributions/chat-session";

export const NativeChatAttachmentActions = (props: { disabled: boolean; upload(files: File[]): void }) => (
  <Tooltip content="Attach files">
    <SdkButton
      aria-label="Attach files"
      data-size="xs"
      data-variant="ghost"
      disabled={props.disabled}
      onClick={() => {
        const picker = document.createElement("input");
        picker.type = "file";
        picker.multiple = true;
        picker.onchange = () => props.upload(Array.from(picker.files ?? []));
        picker.click();
      }}
    >
      <Paperclip size={14} />
    </SdkButton>
  </Tooltip>
);

const isImage = (attachment: ChatAttachment) =>
  attachment.mediaType?.startsWith("image/") || /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(attachment.name);

export const NativeChatAttachmentList = (props: {
  attachments: ChatAttachment[];
  resolvedAttachments?: ChatAttachment[];
  disabled: boolean;
  remove(id: string): void;
}) => {
  // Resolved metadata may lag behind draft edits; the draft owns membership.
  const attachments = props.attachments.map(
    (attachment) => props.resolvedAttachments?.find((resolved) => resolved.id === attachment.id) ?? attachment,
  );
  const container = useUiPortalContainer();
  const [previewId, setPreviewId] = useState<string>();
  const preview = attachments.find((attachment) => attachment.id === previewId);
  if (!attachments.length) return null;
  return (
    <>
      <AttachmentList
        attachments={attachments.map((attachment) => attachment.id)}
        renderBadge={({ attachmentId, size, tone }) => {
          const attachment = attachments.find((attachment) => attachment.id === attachmentId)!;
          return (
            <ResourceBadge
              fileName={attachment.name}
              size={size}
              tone={tone}
              icon={
                isImage(attachment) ? (
                  <img
                    src={attachment.url}
                    alt={`${attachment.name} preview thumbnail`}
                    style={{ width: "18px", height: "18px", borderRadius: "var(--ui-radius)", objectFit: "cover" }}
                  />
                ) : undefined
              }
              onSelect={isImage(attachment) ? () => setPreviewId(attachment.id) : undefined}
              onRemove={props.disabled ? undefined : () => props.remove(attachment.id)}
            />
          );
        }}
      />
      <Dialog
        container={container}
        open={Boolean(preview)}
        onOpenChange={(open) => {
          if (!open) setPreviewId(undefined);
        }}
      >
        <DialogBackdrop />

        <DialogContent style={{ width: "min(48rem, calc(100vw - 2rem))" }}>
          <header className="dashboard-dialog-header">
            <DialogTitle>{preview?.name}</DialogTitle>
            <DialogClose aria-label="Close preview" data-size="sm" data-variant="ghost">
              <X size={16} />
            </DialogClose>
          </header>
          <div className="dashboard-dialog-body">
            {preview && (
              <img
                src={preview.url}
                alt={`${preview.name} preview`}
                style={{ maxHeight: "70vh", maxWidth: "100%", marginInline: "auto", objectFit: "contain" }}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export const uploadNativeChatAttachments = async (
  files: File[],
  run: ChatSession["run"],
  receive: (attachment: ChatAttachment) => void,
) => {
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const result = await run({ type: "upload", name: file.name, mediaType: file.type, data: btoa(binary) });
    const attachment = result && "attachment" in result ? result.attachment : undefined;
    if (!attachment) throw new Error("The attachment was not uploaded.");
    receive(attachment);
  }
};

export const nativeChatTextAttachment = (upload: (files: File[]) => Promise<void>) => (text: string) => {
  void upload([new File([text], "pasted-text.txt", { type: "text/plain" })]).catch(() => undefined);
};
