import { readFile } from "node:fs/promises";
import type { FilePart, HarnessAttachment, SessionAttachmentRef } from "pstdio-api-contracts";
import { readableFilePath } from "pstdio-storage";
import type { SessionsRouteDeps } from "./deps";

type FileRow = NonNullable<Awaited<ReturnType<SessionsRouteDeps["fileService"]["get"]>>>;

export const SESSION_ATTACHMENT_FILE_KIND = "session_attachment";

export class SessionAttachmentError extends Error {}

// In-memory guard against deleting an attachment while its prompt is mid-submission.
// Scoped to a single API process; horizontal scaling would need a shared store.
const submittingAttachments = new Map<string, number>();
const deletions = new Map<string, "checking" | "superseded" | "removing">();

export const sessionAttachmentContentUrl = (projectId: string, fileId: string) =>
  `/v1/projects/${encodeURIComponent(projectId)}/session-attachments/${encodeURIComponent(fileId)}/content`;

export const toSessionAttachment = (projectId: string, file: FileRow) => ({
  fileId: file.id,
  mimeType: file.mime_type,
  sizeBytes: file.size_bytes,
  createdAt: file.created_at,
  updatedAt: file.updated_at,
  file_id: file.id,
  name: file.file_name,
  mime_type: file.mime_type,
  size_bytes: file.size_bytes,
  hash: file.hash,
  url: sessionAttachmentContentUrl(projectId, file.id),
  created_at: file.created_at,
  updated_at: file.updated_at,
});

export const resolveSessionAttachments = async (
  deps: Pick<SessionsRouteDeps, "fileService">,
  projectId: string,
  refs: SessionAttachmentRef[] = [],
) => {
  const attachments: HarnessAttachment[] = [];

  for (const ref of refs) {
    const file = await deps.fileService.get(ref.file_id);
    if (!file || file.project_id !== projectId || file.file_kind !== SESSION_ATTACHMENT_FILE_KIND) {
      throw new SessionAttachmentError(`Session attachment not found: ${ref.file_id}`);
    }

    attachments.push({
      fileId: file.id,
      fileName: file.file_name,
      mimeType: file.mime_type,
      sizeBytes: file.size_bytes,
      localPath: await readableFilePath(file.storage_path, file.file_name),
      url: sessionAttachmentContentUrl(projectId, file.id),
    });
  }

  return attachments;
};

export const withResolvedSubmittingSessionAttachments = async <T>(
  deps: Pick<SessionsRouteDeps, "fileService">,
  projectId: string,
  refs: SessionAttachmentRef[] | undefined,
  operation: (attachments: HarnessAttachment[]) => Promise<T>,
) => {
  const fileIds = (refs ?? []).map((ref) => ref.file_id);

  for (const fileId of fileIds) {
    if (deletions.get(fileId) === "removing")
      throw new SessionAttachmentError(`Session attachment not found: ${fileId}`);
  }
  for (const fileId of fileIds) {
    // Even a submission that finishes before the scan returns invalidates its result.
    if (deletions.has(fileId)) deletions.set(fileId, "superseded");
    submittingAttachments.set(fileId, (submittingAttachments.get(fileId) ?? 0) + 1);
  }

  try {
    const attachments = await resolveSessionAttachments(deps, projectId, refs);
    return await operation(attachments);
  } finally {
    for (const fileId of fileIds) {
      const remaining = submittingAttachments.get(fileId)! - 1;
      if (remaining) submittingAttachments.set(fileId, remaining);
      else submittingAttachments.delete(fileId);
    }
  }
};

export const sessionAttachmentFileParts = (attachments: HarnessAttachment[]): FilePart[] =>
  attachments.map((attachment) => ({
    type: "file",
    fileId: attachment.fileId,
    filename: attachment.fileName,
    mediaType: attachment.mimeType ?? undefined,
    size: attachment.sizeBytes,
    url: attachment.url,
  }));

export const getProjectSessionAttachment = async (
  deps: Pick<SessionsRouteDeps, "fileService">,
  projectId: string,
  fileId: string,
) => {
  const file = await deps.fileService.get(fileId);
  if (!file || file.project_id !== projectId || file.file_kind !== SESSION_ATTACHMENT_FILE_KIND) return null;
  return file;
};

const messageReferencesFile = (message: { parts: Array<{ type: string; fileId?: string }> }, fileId: string) =>
  message.parts.some((part) => part.type === "file" && part.fileId === fileId);

const activeSessionReferencesFile = (
  session: { id: string },
  deps: Pick<SessionsRouteDeps, "sessionService">,
  fileId: string,
) => deps.sessionService.store.get(session.id)?.submittedAttachmentFileIds.has(fileId) ?? false;

export const isMissingFileError = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";

export const isSessionAttachmentSubmitted = async (
  deps: Pick<SessionsRouteDeps, "fileService" | "sessionQueueEntriesService" | "sessionService">,
  projectId: string,
  fileId: string,
) => {
  if (submittingAttachments.has(fileId)) return true;
  if (await deps.sessionQueueEntriesService.hasAttachment(fileId)) return true;

  const sessions = await deps.sessionService.list(projectId, { includeArchived: true });
  if (sessions.some((session) => activeSessionReferencesFile(session, deps, fileId))) return true;

  for (const session of sessions) {
    if (!session.session_file_id) continue;

    const file = await deps.fileService.get(session.session_file_id);
    if (!file) continue;

    try {
      const messages = JSON.parse(await readFile(file.storage_path, "utf-8")) as Array<{
        parts: Array<{ type: string; fileId?: string }>;
      }>;
      if (messages.some((message) => messageReferencesFile(message, fileId))) return true;
    } catch (error) {
      if (isMissingFileError(error)) continue;
      throw error;
    }
  }

  return false;
};

export const removeUnsubmittedAttachment = async (
  deps: Parameters<typeof isSessionAttachmentSubmitted>[0],
  projectId: string,
  fileId: string,
  read = (check: () => Promise<boolean>) => check(),
) => {
  if (deletions.has(fileId)) return false;
  deletions.set(fileId, "checking");
  try {
    const submitted = await read(() => isSessionAttachmentSubmitted(deps, projectId, fileId));
    if (submitted || deletions.get(fileId) === "superseded") return false;
    deletions.set(fileId, "removing");
    await deps.fileService.remove(fileId);
    return true;
  } finally {
    deletions.delete(fileId);
  }
};
