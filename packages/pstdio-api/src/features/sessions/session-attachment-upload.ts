import { isUtf8 } from "node:buffer";
import { maxSessionAttachmentBytes, sessionAttachmentMimeType } from "pstdio-api-contracts/session-attachment-types";
import type { SessionsRouteDeps } from "./deps";
import { SESSION_ATTACHMENT_FILE_KIND, toSessionAttachment } from "./session-attachments";

export class SessionAttachmentUploadError extends Error {
  constructor(
    message: string,
    readonly status: 413 | 415,
  ) {
    super(message);
  }
}

const isTextAttachment = (data: Buffer) => {
  const littleEndian = data[0] === 0xff && data[1] === 0xfe;
  const bigEndian = data[0] === 0xfe && data[1] === 0xff;
  if (!littleEndian && !bigEndian) return !data.includes(0) && isUtf8(data);
  try {
    const decoder = new TextDecoder(littleEndian ? "utf-16le" : "utf-16be", { fatal: true });
    return !decoder.decode(data).includes("\0");
  } catch {
    return false;
  }
};

export const uploadSessionAttachment = async (
  deps: SessionsRouteDeps,
  projectId: string,
  input: { name: string; data: Uint8Array | ArrayBuffer; mimeType?: string | null; fileId?: string },
) => {
  if (input.data.byteLength > maxSessionAttachmentBytes)
    throw new SessionAttachmentUploadError("Session attachments must be 25 MiB or smaller.", 413);
  const data = Buffer.from(input.data instanceof ArrayBuffer ? new Uint8Array(input.data) : input.data);
  const mimeType = sessionAttachmentMimeType(input.name, input.mimeType);
  if (!mimeType && !isTextAttachment(data))
    throw new SessionAttachmentUploadError(
      "Unsupported attachment. Choose a text file, image, PDF, or XLSX workbook.",
      415,
    );
  const file = await deps.fileService.upload({
    project_id: projectId,
    id: input.fileId,
    file_name: input.name,
    file_kind: SESSION_ATTACHMENT_FILE_KIND,
    data,
    mime_type: mimeType ?? "text/plain",
  });
  return toSessionAttachment(projectId, file);
};
