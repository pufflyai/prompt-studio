import { readFile } from "node:fs/promises";
import type { HarnessAttachment, SessionMessagePart } from "@pstdio/sdk/extensions";

export interface PiImage {
  type: "image";
  data: string;
  mimeType: string;
}

const images = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

// RPC mode refuses @file arguments, so build the same input Pi's own file processing gives a prompt.
export const piPromptInput = async (prompt: string, attachments: readonly HarnessAttachment[] = []) => {
  let text = "";
  const content: PiImage[] = [];
  for (const attachment of attachments) {
    const bytes = await readFile(attachment.localPath);
    if (bytes.length === 0) continue;
    const name = attachment.localPath;
    if (attachment.mimeType && images.has(attachment.mimeType)) {
      const { formatDimensionNote, resizeImage } = await import("@earendil-works/pi-coding-agent");
      const resized = await resizeImage(bytes, attachment.mimeType);
      if (!resized) {
        text += `<file name="${name}">[Image omitted: could not be resized below the inline image size limit.]</file>\n`;
        continue;
      }
      content.push({ type: "image", mimeType: resized.mimeType, data: resized.data });
      text += `<file name="${name}">${formatDimensionNote(resized) ?? ""}</file>\n`;
    } else {
      text += `<file name="${name}">\n${bytes.toString("utf8")}\n</file>\n`;
    }
  }
  return { message: prompt + text, ...(content.length ? { images: content } : {}) };
};

/** Conversation parts for input as the person sent it, not as Pi expanded it. */
export const promptParts = (prompt: string, attachments: readonly HarnessAttachment[] = []): SessionMessagePart[] => [
  { type: "text", text: prompt },
  ...attachments.map((file) => ({
    type: "file" as const,
    fileId: file.fileId,
    filename: file.fileName,
    mediaType: file.mimeType ?? undefined,
    size: file.sizeBytes,
    url: file.url,
  })),
];
