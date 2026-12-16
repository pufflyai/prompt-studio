import { isUtf8 } from "node:buffer";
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

const isTextType = (type: string) =>
  type.startsWith("text/") || type === "application/json" || type === "application/javascript";

const attachmentType = (name: string, data: Buffer, mimeType?: string | null) => {
  const known = sessionAttachmentMimeType(name, mimeType);
  if (known && (!isTextType(known) || !mimeType?.includes(";"))) return known;
  const hint = mimeType?.split(";")[0]?.trim().toLowerCase();
  const declaredText = hint && isTextType(hint);
  if (!data.length && !declaredText) return known;

  // Preserve a validated charset even when the file is ASCII or has a known suffix.
  try {
    const charset = declaredText && mimeType ? new MIMEType(mimeType).params.get("charset") : null;
    const encoding = utf16ByteOrder(data) ?? charset;
    if (encoding) {
      const decoder = new TextDecoder(encoding, { fatal: true });
      if (decoder.decode(data).includes("\0")) return known;
      const type = known ?? "text/plain";
      return charset ? `${type}; charset=${decoder.encoding}` : type;
    }
  } catch {
    // Unknown or invalid encoding hints do not override the filename or valid UTF-8 bytes.
  }
  if (known) return known;
  if (!data.includes(0) && isUtf8(data)) return "text/plain";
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
