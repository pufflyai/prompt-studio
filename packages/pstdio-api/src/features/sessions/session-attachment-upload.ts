import { MIMEType } from "node:util";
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

const utf16ByteOrder = (data: Buffer) => {
  if (data[0] === 0xff && data[1] === 0xfe) return "utf-16le";
  if (data[0] === 0xfe && data[1] === 0xff) return "utf-16be";
};

// Browser file pickers often provide no charset. A run of alternating zero
// bytes at the start of an unmarked patch indicates UTF-16 line content.
const unmarkedUtf16 = (data: Buffer) => {
  if (data.length < 8 || data.length % 2 !== 0) return;
  const high = data[0] === 0 ? 0 : 1;
  for (let i = 0; i < 8; i += 2) {
    if (data[i + high] !== 0 || data[i + 1 - high] === 0) return;
  }
  return high === 0 ? "utf-16be" : "utf-16le";
};

// MIME sniffing's binary data bytes exclude whitespace and terminal escapes.
// Check the bytes directly so single-byte text needs no guessed code page.
const hasBinaryBytes = (data: Buffer) => {
  for (const byte of data) {
    if (byte < 9 || byte === 11 || (byte > 13 && byte < 32 && byte !== 27)) return true;
  }
  return false;
};

const isTextType = (type: string) =>
  type.startsWith("text/") || type === "application/json" || type === "application/javascript";

const attachmentType = (name: string, data: Buffer, mimeType?: string | null) => {
  const known = sessionAttachmentMimeType(name, mimeType);
  if (known && (!isTextType(known) || !mimeType?.includes(";"))) return known;
  const hint = mimeType?.split(";")[0]?.trim().toLowerCase();
  const declaredText = hint && isTextType(hint);
  if (!data.length && !declaredText) return known;

  const marked = utf16ByteOrder(data);
  try {
    const charset = declaredText && mimeType ? new MIMEType(mimeType).params.get("charset") : null;
    const encoding = marked ?? charset ?? unmarkedUtf16(data);
    if (encoding) {
      const decoder = new TextDecoder(encoding, { fatal: true });
      if (decoder.decode(data).includes("\0")) return known;
      const type = known ?? "text/plain";
      return marked && !charset ? type : `${type}; charset=${decoder.encoding}`;
    }
  } catch {
    // An invalid charset hint cannot establish the file type.
  }
  if (known) return known;
  if (!marked && !hasBinaryBytes(data)) return "text/plain";
};

export const uploadSessionAttachment = async (
  deps: SessionsRouteDeps,
  projectId: string,
  input: { name: string; data: Uint8Array | ArrayBuffer; mimeType?: string | null; fileId?: string },
) => {
  if (input.data.byteLength > maxSessionAttachmentBytes)
    throw new SessionAttachmentUploadError("Session attachments must be 25 MiB or smaller.", 413);
  const data = Buffer.from(input.data instanceof ArrayBuffer ? new Uint8Array(input.data) : input.data);
  const mimeType = attachmentType(input.name, data, input.mimeType);
  if (!mimeType)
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
    mime_type: mimeType,
  });
  return toSessionAttachment(projectId, file);
};
