import { Button } from "@ui-sdk/react/button";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { ImageViewer } from "@/components/image-viewer/image-viewer";
import { Chip } from "@/components/primitives/chip";
import "./attachment-chip.css";

export interface AttachmentChipProps {
  file: File;
  /** Accessible label for the remove control; the caller owns translation. */
  removeLabel: string;
  disabled?: boolean;
  onRemove: () => void;
}

const isImage = (file: File) => file.type.startsWith("image/");

const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes.toString()} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024).toString()} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/**
 * A file queued for upload, before the resource it belongs to exists. Removal
 * lives on the chip because there is no other surface between picking a file
 * and submitting where a mistaken attachment can be taken back.
 */
export const AttachmentChip = (props: AttachmentChipProps) => {
  const { file, removeLabel, disabled, onRemove } = props;
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Object URLs are only needed for image previews; revoke on unmount/file swap
  // so we don't leak blobs while the dialog is open.
  useEffect(() => {
    if (!isImage(file)) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const name = <span className="pstdio-attachment-name">{file.name}</span>;

  return (
    <Chip className="pstdio-attachment-chip">
      {previewUrl ? (
        <ImageViewer images={[{ src: previewUrl, alt: file.name }]} placement="top">
          <button type="button" className="pstdio-attachment-preview">
            {name}
          </button>
        </ImageViewer>
      ) : (
        name
      )}
      <span className="pstdio-attachment-size">{formatSize(file.size)}</span>
      <Button
        data-size="xs"
        data-variant="ghost"
        data-icon="true"
        aria-label={removeLabel}
        disabled={disabled}
        onClick={onRemove}
      >
        <X size={12} aria-hidden />
      </Button>
    </Chip>
  );
};
