import {
  type ActivityAuthor,
  type PublishResourceActivity,
  type ResourceActivityEntry,
  resourceActivityEntrySchema,
} from "pst-api-contracts";
import { type ResourceRef, resourceKey } from "pst-api-contracts/extension-kernel";

interface Reader {
  read(id: string): Promise<{ value: unknown; exists: boolean; deleted: boolean }>;
}
const revisionKey = (value: ResourceActivityEntry["revision"]) =>
  value && JSON.stringify([value.workspaceId, value.headSha, value.baseSha, value.revision, value.attemptId]);
const reviewReference = async (
  records: Reader,
  resource: ResourceRef,
  input: PublishResourceActivity,
  author: ActivityAuthor,
) => {
  const implementation = resourceActivityEntrySchema.parse(
    (await records.read(`entry/${input.implementationId}`)).value,
  );
  if (
    resourceKey(implementation.resource) !== resourceKey(resource) ||
    implementation.kind !== "implementation" ||
    revisionKey(implementation.revision) !== revisionKey(input.revision)
  )
    throw new Error("Review must name the exact implementation revision on this resource.");
  if (implementation.author.id === author.id)
    throw new Error("An independent reviewer must differ from the implementer.");
};
export const activityDiscussion = async (
  resource: ResourceRef,
  input: PublishResourceActivity,
  author: ActivityAuthor,
  get: (id: string) => Promise<ResourceActivityEntry | undefined>,
) => {
  let discussionSessionId = author.type === "agent" ? author.id : undefined;
  if (input.replyToId) {
    const parent = await get(input.replyToId);
    if (
      !parent ||
      resourceKey(parent.resource) !== resourceKey(resource) ||
      parent.kind !== "comment" ||
      parent.replyToId
    )
      throw new Error("Reply requires a discussion on this resource.");
    discussionSessionId = parent.sessionId;
  }
  // The source is validated by Activity. Targeted comments get a session only on handoff.
  if (input.kind !== "comment" || input.target) discussionSessionId = undefined;
  let reviewQuote: string | undefined;
  if (input.reviewFinding) {
    const { reviewId, index } = input.reviewFinding;
    const review = await get(reviewId);
    const finding = review?.findings?.[index];
    if (!review || review.kind !== "review" || resourceKey(review.resource) !== resourceKey(resource) || !finding)
      throw new Error("The review finding does not exist on this resource.");
    const location = finding.path && [finding.path, finding.startLine].filter(Boolean).join(":");
    reviewQuote = [`Finding ${index + 1}`, location, finding.body].filter(Boolean).join(" · ").slice(0, 10000);
  }
  return { reviewQuote, discussionSessionId };
};

export const discussionContent = (
  { key: _key, attachmentIds: _ids, ...content }: PublishResourceActivity,
  discussion: { reviewQuote?: string; discussionSessionId?: string },
  historical?: ResourceRef,
) => ({
  ...content,
  sessionId: historical ? undefined : discussion.discussionSessionId,
  ...(discussion.reviewQuote ? { quote: discussion.reviewQuote } : {}),
});

export const activityEntryLinks = async (
  records: Reader,
  resource: ResourceRef,
  input: PublishResourceActivity,
  author: ActivityAuthor,
) => {
  const discussion = await activityDiscussion(resource, input, author, async (id) => {
    const row = await records.read(`entry/${id}`);
    if (!row.exists || row.deleted) return;
    return resourceActivityEntrySchema.safeParse(row.value).data;
  });
  if (input.kind === "review") await reviewReference(records, resource, input, author);
  const attachments: ResourceActivityEntry["attachments"] = [];
  for (const attachmentId of input.attachmentIds ?? []) {
    const attachment = await records.read(`attachment/${attachmentId}`);
    const value = attachment.value as { scope?: string; attachment?: ResourceActivityEntry["attachments"][number] };
    if (!attachment.exists || attachment.deleted || value?.scope !== resourceKey(resource) || !value.attachment)
      throw new Error("Attachment belongs to another resource.");
    attachments.push(value.attachment);
  }
  return { attachments, discussion };
};
