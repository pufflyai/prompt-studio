import { Box, Dialog, IconButton, Image } from "@chakra-ui/react";
import { Portal, ResourceBadge, resolveIconComponent } from "@pstdio/ui";
import { AttachmentList } from "@pstdio/ui/chat-ui";
import { useEffect, useRef, useState } from "react";
import { imageType } from "../image-type";
import type { Translate } from "./shared";

const Close = resolveIconComponent("x");
export type ActivityFile = File | { name: string; fileId: string };
export type ReadImage = (runId: string, fileId: string) => Promise<string>;

interface FilesProps {
  files?: ActivityFile[];
  runId?: string;
  readImage?: ReadImage;
  t: Translate;
  onRemove?(index: number): void;
  disabled?: boolean;
}

function FileBadge({
  file,
  readImage,
  runId,
  remove,
  preview,
}: Pick<FilesProps, "readImage" | "runId"> & {
  file: ActivityFile;
  remove?: () => void;
  preview(url: string): void;
}) {
  const badge = useRef<HTMLDivElement>(null);
  const localFile = file instanceof File ? file : undefined;
  const fileId = "fileId" in file ? file.fileId : undefined;
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    setUrl(undefined);
    if (localFile) {
      if (!localFile.type.startsWith("image/") && !imageType(localFile.name)) return;
      const local = URL.createObjectURL(localFile);
      setUrl(local);
      return () => URL.revokeObjectURL(local);
    }
    if (!readImage || !runId || !fileId || !imageType(file.name) || !badge.current) return;
    let active = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void readImage(runId, fileId)
        .then((src) => {
          if (active) setUrl(src);
        })
        .catch(() => {
          /* Keep the filename if the session file is unavailable. */
        });
    });
    observer.observe(badge.current);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [localFile, fileId, file.name, readImage, runId]);
  return (
    <Box ref={badge} minW="0" maxW="full">
      <ResourceBadge
        fileName={file.name}
        size={runId ? "sm" : "md"}
        tone="neutral"
        icon={
          url ? (
            <Image
              src={url}
              alt={file.name}
              boxSize="18px"
              borderRadius="xs"
              objectFit="cover"
              onError={() => setUrl(undefined)}
            />
          ) : undefined
        }
        onSelect={url ? () => preview(url) : undefined}
        tabIndex={url ? 0 : undefined}
        onKeyDown={(event) => {
          if (url && event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            event.stopPropagation();
            preview(url);
          }
        }}
        onRemove={remove}
      />
    </Box>
  );
}

export function Files({ files, t, runId, readImage, onRemove, disabled }: FilesProps) {
  const [preview, setPreview] = useState<{ name: string; url: string }>();
  if (!files?.length) return null;
  return (
    <>
      <AttachmentList
        attachments={files.map((_, index) => String(index))}
        renderBadge={({ attachmentId }) => {
          const i = Number(attachmentId);
          const file = files[i];
          return (
            <FileBadge
              file={file}
              readImage={readImage}
              runId={runId}
              remove={!disabled && onRemove ? () => onRemove(i) : undefined}
              preview={(url) => setPreview({ name: file.name, url })}
            />
          );
        }}
      />
      <Dialog.Root
        lazyMount
        unmountOnExit
        open={!!preview}
        onOpenChange={({ open }) => {
          if (!open) setPreview(undefined);
        }}
      >
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content maxW="min(48rem, calc(100vw - 2rem))">
              <Dialog.Header>
                <Dialog.Title overflowWrap="anywhere">{preview?.name}</Dialog.Title>
                <Dialog.CloseTrigger asChild>
                  <IconButton
                    type="button"
                    aria-label={t("agents.closePreview", "Close preview")}
                    size="sm"
                    variant="ghost"
                  >
                    {Close && <Close />}
                  </IconButton>
                </Dialog.CloseTrigger>
              </Dialog.Header>
              <Dialog.Body p="md">
                {preview && (
                  <Image src={preview.url} alt={preview.name} maxH="70vh" maxW="100%" mx="auto" objectFit="contain" />
                )}
              </Dialog.Body>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </>
  );
}
