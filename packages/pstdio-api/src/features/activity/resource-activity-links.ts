import {
  type ActivityAuthor,
  type PublishResourceActivity,
  type ResourceActivityEntry,
  resourceActivityEntrySchema,
} from "pstdio-api-contracts";
import { type ResourceRef, resourceKey } from "pstdio-api-contracts/extension-kernel";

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
export const activityEntryLinks = async (
  records: Reader,
  resource: ResourceRef,
  input: PublishResourceActivity,
  author: ActivityAuthor,
) => {
  let discussionSessionId: string | undefined;
  if (input.replyToId) {
    const parent = resourceActivityEntrySchema.parse((await records.read(`entry/${input.replyToId}`)).value);
    if (resourceKey(parent.resource) !== resourceKey(resource) || parent.kind !== "comment" || parent.replyToId)
      throw new Error("Reply requires a discussion on this resource.");
    discussionSessionId = parent.sessionId;
  }
  // The source is validated by Activity. Targeted comments get a session only on handoff.
  if (input.kind !== "comment" || input.target) discussionSessionId = undefined;
  else if (author.type === "agent") discussionSessionId = author.id;
  let reviewQuote: string | undefined;
  if (input.reviewFinding) {
    const { reviewId, index } = input.reviewFinding;
    const reference = await records.read(`entry/${reviewId}`);
    const review = resourceActivityEntrySchema.safeParse(reference.value);
    const finding = review.success ? review.data.findings?.[index] : undefined;
    if (
      !reference.exists ||
      reference.deleted ||
      !review.success ||
      review.data.kind !== "review" ||
      resourceKey(review.data.resource) !== resourceKey(resource) ||
      !finding
    )
      throw new Error("The review finding does not exist on this resource.");
    const location = finding.path && [finding.path, finding.startLine].filter(Boolean).join(":");
    reviewQuote = [`Finding ${index + 1}`, location, finding.body].filter(Boolean).join(" · ").slice(0, 10000);
  }
  if (input.kind === "review") await reviewReference(records, resource, input, author);
  const attachments: ResourceActivityEntry["attachments"] = [];
  for (const attachmentId of input.attachmentIds ?? []) {
    const attachment = await records.read(`attachment/${attachmentId}`);
    const value = attachment.value as { scope?: string; attachment?: ResourceActivityEntry["attachments"][number] };
    if (!attachment.exists || attachment.deleted || value?.scope !== resourceKey(resource) || !value.attachment)
      throw new Error("Attachment belongs to another resource.");
    attachments.push(value.attachment);
  }
  return { attachments, reviewQuote, discussionSessionId };
};
