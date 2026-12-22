import type { ActivityAuthor, PublishResourceActivity, ResourceActivityEntry } from "pst-api-contracts";
import { type JsonObject, type Records, type ResourceRef, resourceKey } from "pst-api-contracts/extension-kernel";
import { activityDiscussion } from "../../features/activity/resource-activity-links";
import { readActivityAttachmentMetadata } from "./activity-attachments";
import { activityAttachmentId, activityEntry, activityEntryId } from "./activity-values";

const revisionKey = (value: ResourceActivityEntry["revision"]) =>
  value && JSON.stringify([value.workspaceId, value.headSha, value.baseSha, value.revision, value.attemptId]);

export const activityEntryLinks = async (
  records: Records,
  resource: ResourceRef,
  input: PublishResourceActivity,
  author: ActivityAuthor,
  subject: { target: string; details: JsonObject } | undefined,
) => {
  const scope = resourceKey(resource);
  const links: JsonObject = subject ? { [`subject:${subject.target}`]: subject.details } : {};
  const discussion = await activityDiscussion(resource, input, author, async (id) => {
    const row = await records.get(activityEntryId(id));
    return row && activityEntry(row.value);
  });
  if (input.replyToId) links[`reply:${activityEntryId(input.replyToId)}`] = true;
  if (input.reviewFinding) links[`finding:${activityEntryId(input.reviewFinding.reviewId)}`] = true;
  if (input.kind === "review") {
    const record = await records.get(activityEntryId(input.implementationId!));
    const implementation = record && activityEntry(record.value);
    if (
      !implementation ||
      resourceKey(implementation.resource) !== scope ||
      implementation.kind !== "implementation" ||
      revisionKey(implementation.revision) !== revisionKey(input.revision)
    )
      throw new Error("Review must name the exact implementation revision on this resource.");
    if (implementation.author.id === author.id)
      throw new Error("An independent reviewer must differ from the implementer.");
    links[`implementation:${activityEntryId(input.implementationId!)}`] = true;
  }
  const attachments: ResourceActivityEntry["attachments"] = [];
  for (const id of input.attachmentIds ?? []) {
    const { attachment } = await readActivityAttachmentMetadata(records, id, scope);
    attachments.push(attachment);
    links[`attachment:${activityAttachmentId(id)}`] = true;
  }
  return { attachments, links, discussion };
};
