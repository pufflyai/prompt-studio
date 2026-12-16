import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import type { EpicTypeBinding } from "../public-command-refs";
import { tagsCollection } from "./collections";
import { seedDefaultTags } from "./seed";

const candidates = (items: { id: string; name: string }[]) => items.map(({ id, name }) => ({ id, name }));

export async function resolveEpicType(
  storage: ExtensionStorageApi,
  input: { tagId?: string; optionId?: string },
): Promise<EpicTypeBinding> {
  const tags = await seedDefaultTags(storage);
  const matching = tags.filter((tag) => tag.id === "default-type" || tag.name.trim().toLowerCase() === "type");
  if (!input.tagId && matching.length !== 1) {
    return { status: "select-tag", candidates: candidates(matching.length ? matching : tags) };
  }
  const tagId = input.tagId ?? matching[0].id;
  const collection = tagsCollection(storage);
  while (true) {
    const observed = await collection.read(tagId);
    if (!observed) throw new Error(`Unknown project tag: ${tagId}`);
    const tag = observed.value;
    const options = tag.options.filter((option) => option.name.trim().toLowerCase() === "epic");
    if (!input.optionId && options.length > 1) {
      return { status: "select-option", tagId, candidates: candidates(options) };
    }
    const existing = input.optionId ? tag.options.find((option) => option.id === input.optionId) : options[0];
    if (existing) return { status: "resolved", tagId, optionId: existing.id };
    if (input.optionId) throw new Error(`Unknown option ${input.optionId} on project tag ${tagId}`);

    const option = {
      id: storage.ids.create(),
      name: "Epic",
      color: "gray",
      icon: null,
      description: null,
      sortOrder: Math.max(-1, ...tag.options.map((item) => item.sortOrder)) + 1,
    };
    if (await collection.updateIfUnchanged(tagId, observed.revision, { ...tag, options: [...tag.options, option] })) {
      return { status: "resolved", tagId, optionId: option.id };
    }
  }
}
