import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { readTagDefinitions } from "./definition-query";
import { ticketTagAttributeId } from "./mappers";
import { assertOneTagValue, isSingleSelectTicketTag, sameTicketTags, tagValue, withTagValue } from "./ticket-tags";
import type { StoredTag, StoredTicket } from "./types";

const selectedTagOptions = (value: unknown, options: Set<string>) => {
  if (Array.isArray(value)) return value.filter((id): id is string => typeof id === "string" && options.has(id));
  if (typeof value === "string" && options.has(value)) return [value];
  return [];
};

const validateTagDestination = (tag: StoredTag | undefined, value: unknown, expectedTagType?: string) => {
  if (!expectedTagType) return;
  if (!tag || (isSingleSelectTicketTag(tag) ? "single_select" : tag.type) !== expectedTagType)
    throw new Error("This tag changed. Refresh before editing the ticket.");
  const values = Array.isArray(value) ? value : [value];
  if (values.some((id) => id && !tag.options.some((option) => option.id === id)))
    throw new Error("This tag value was removed. Refresh before editing the ticket.");
};

/** Validate the complete edit before storing any of its values. */
export const ticketWithAttributes = async <T extends StoredTicket>(
  storage: ExtensionStorageApi,
  ticket: T,
  attributes: Record<string, unknown>,
  expectedTagType?: string,
): Promise<T> => {
  let statusId = ticket.statusId;
  let tags = ticket.tags ?? {};
  const tagDefinitions = Object.keys(attributes).some((id) => id !== "status") ? await readTagDefinitions(storage) : [];
  for (const [attributeId, value] of Object.entries(attributes)) {
    if (attributeId === "status") {
      statusId = typeof value === "string" && value ? value : null;
      continue;
    }
    const tag = tagDefinitions.find((tag) => tag.id === attributeId || ticketTagAttributeId(tag) === attributeId);
    validateTagDestination(tag, value, expectedTagType);
    if (!tag) continue;
    const selected = selectedTagOptions(value, new Set(tag.options.map(({ id }) => id)));
    assertOneTagValue(tag, selected, tags[tag.id]);
    // Only this tag's key changes, so an edit to another tag on another device still merges.
    tags = withTagValue(tags, tag.id, tagValue(tag, selected, tags[tag.id]));
  }
  const tagsChanged = !sameTicketTags(tags, ticket.tags);
  if (!tagsChanged && statusId === ticket.statusId) return ticket;
  return { ...ticket, statusId, ...(tagsChanged ? { tags } : {}) };
};
