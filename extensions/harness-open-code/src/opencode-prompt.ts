import { readFile } from "node:fs/promises";
import type { HarnessAttachment } from "@pstdio/sdk/extensions";

// OpenCode ingests attachments as file parts (true vision for images) rather than
// a text manifest the model would have to read with a tool — that read step hung.
const toFilePart = async (attachment: HarnessAttachment) => {
  const mime = attachment.mimeType || "application/octet-stream";
  const bytes = await readFile(attachment.localPath);
  return { name: attachment.fileName, uri: `data:${mime};base64,${bytes.toString("base64")}` };
};

export const promptBody = async (text: string, attachments?: HarnessAttachment[], harnessRequestId?: string) => {
  const files = attachments?.length ? await Promise.all(attachments.map(toFilePart)) : undefined;
  const metadata = {
    ...(attachments?.length ? { pstdioAttachments: attachments.map(({ fileId }) => fileId) } : {}),
    ...(harnessRequestId ? { pstdioRequestId: harnessRequestId } : {}),
  };
  return { text, files, metadata: files || harnessRequestId ? metadata : undefined };
};
