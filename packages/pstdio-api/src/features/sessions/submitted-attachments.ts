import type { HarnessAttachment } from "pstdio-api-contracts";
import type { ActiveSession } from "./session-store";

export const markSubmittedAttachments = (entry: ActiveSession, attachments: HarnessAttachment[] | undefined) => {
  for (const attachment of attachments ?? []) {
    entry.submittedAttachmentFileIds.add(attachment.fileId);
  }
};

export const submittedAttachmentFileIds = (attachments: HarnessAttachment[] | undefined) =>
  attachments?.map((attachment) => attachment.fileId) ?? [];
