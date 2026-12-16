import { Dialog, IconButton, Image } from "@chakra-ui/react";
import { type ChatAttachment, sessionBrowserId } from "@pstdio/sdk/extensions";
import { ResourceBadge, Tooltip } from "@pstdio/ui";
import { AttachmentList } from "@pstdio/ui/chat-ui";
import { Paperclip, X } from "lucide-react";
import { maxSessionAttachmentBytes } from "pstdio-api-contracts/session-attachment-types";
import { useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { ChatSession } from "../../extension-host/contributions/chat-session";

export const NativeChatAttachmentActions = (props: { disabled: boolean; upload(files: File[]): void }) => {
  const { t: translate } = useWorkbenchTranslation();
  return (
    <Tooltip content={translate("attachFiles")}>
      <IconButton
        aria-label={translate("attachFiles")}
        size="xs"
        variant="ghost"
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
      </IconButton>
    </Tooltip>
  );
};

const isImage = (attachment: ChatAttachment) =>
  attachment.mediaType?.startsWith("image/") || /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(attachment.name);

export const NativeChatAttachmentList = (props: {
  attachments: ChatAttachment[];
  resolvedAttachments?: ChatAttachment[];
  disabled: boolean;
  remove(id: string): void;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  // Resolved metadata may lag behind draft edits; the draft owns membership.
  const attachments = props.attachments.map(
    (attachment) => props.resolvedAttachments?.find((resolved) => resolved.id === attachment.id) ?? attachment,
  );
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
                  <Image
                    src={attachment.url}
                    alt={translate("previewThumbnail", { name: attachment.name })}
                    boxSize="18px"
                    borderRadius="xs"
                    objectFit="cover"
                  />
                ) : undefined
              }
              onSelect={isImage(attachment) ? () => setPreviewId(attachment.id) : undefined}
              onRemove={props.disabled ? undefined : () => props.remove(attachment.id)}
            />
          );
        }}
      />
      <Dialog.Root
        open={Boolean(preview)}
        onOpenChange={({ open }) => {
          if (!open) setPreviewId(undefined);
        }}
      >
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content maxW="min(48rem, calc(100vw - 2rem))">
            <Dialog.Header>
              <Dialog.Title>{preview?.name}</Dialog.Title>
              <Dialog.CloseTrigger asChild>
                <IconButton aria-label={translate("closePreview")} size="sm" variant="ghost">
                  <X size={16} />
                </IconButton>
              </Dialog.CloseTrigger>
            </Dialog.Header>
            <Dialog.Body p="md">
              {preview && (
                <Image
                  src={preview.url}
                  alt={translate("previewOf", { name: preview.name })}
                  maxH="70vh"
                  maxW="100%"
                  mx="auto"
                  objectFit="contain"
                />
              )}
            </Dialog.Body>
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>
    </>
  );
};

const readAttachment = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.readAsDataURL(file);
  });

export const uploadNativeChatAttachments = async (
  files: File[],
  run: ChatSession["run"],
  extensionId: string | undefined,
  receive: (attachment: ChatAttachment) => void,
) => {
  const failures: string[] = [];
  for (const file of files) {
    try {
      if (extensionId === sessionBrowserId && file.size > maxSessionAttachmentBytes)
        throw new Error("Session attachments must be 25 MiB or smaller.");
      const data = await readAttachment(file);
      const result = await run({ type: "upload", name: file.name, mediaType: file.type, data });
      if (!result?.attachment) throw new Error("The attachment was not uploaded.");
      receive(result.attachment);
    } catch (error) {
      failures.push(`${file.name} — ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length) throw new Error(failures.join("\n"));
};

export const nativeChatTextAttachment = (upload: (files: File[]) => Promise<void>) => (text: string) => {
  void upload([new File([text], "pasted-text.txt", { type: "text/plain" })]).catch(() => undefined);
};
