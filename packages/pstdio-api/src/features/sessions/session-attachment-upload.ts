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

const textAttachmentType = (data: Buffer, mimeType?: string | null) => {
  const declaredText = mimeType?.trim().toLowerCase().startsWith("text/");
  if (!data.length && !declaredText) return;
  if (!data.includes(0) && isUtf8(data)) return "text/plain";
  const bom = utf16ByteOrder(data);
  try {
    const encoding = bom ?? (declaredText && mimeType ? new MIMEType(mimeType).params.get("charset") : null);
    if (!encoding) return;
    const decoder = new TextDecoder(encoding, { fatal: true });
    if (decoder.decode(data).includes("\0")) return;
    return bom ? "text/plain" : `text/plain; charset=${decoder.encoding}`;
  } catch {
    return;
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
  const mimeType = sessionAttachmentMimeType(input.name, input.mimeType) ?? textAttachmentType(data, input.mimeType);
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
