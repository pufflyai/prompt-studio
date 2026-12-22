import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { sortedBySortOrder } from "../utils/sort";
import { putStatus, putTag } from "./collections";
import { indexedStatuses, indexedTags, readStatusDefinitions, readTagDefinitions } from "./definition-query";
import type { StoredStatus, StoredTag, StoredTagOption } from "./types";

const statusSeedPromises = new WeakMap<ExtensionStorageApi, Promise<StoredStatus[]>>();
const tagSeedPromises = new WeakMap<ExtensionStorageApi, Promise<StoredTag[]>>();
const STATUS_SEED_MARKER = "__pstdio-planner:default-statuses-seeded";
const TAG_SEED_MARKER = "__pstdio-planner:default-tags-seeded";

export const DEFAULT_STATUSES: StoredStatus[] = [
  {
    id: "backlog",
    name: "Backlog",
    color: "gray",
    icon: "status-backlog",
    sortOrder: 0,
    isDefault: true,
    canCreate: true,
    columnActions: [],
  },
  {
    id: "ready",
    name: "Todo",
    color: "purple",
    icon: "status-todo",
    sortOrder: 1,
    isDefault: false,
    canCreate: false,
    columnActions: [],
  },
  {
    id: "in-progress",
    name: "In Progress",
    color: "blue",
    icon: "status-progress",
    sortOrder: 2,
    isDefault: false,
    canCreate: false,
    columnActions: [],
  },
  {
    id: "blocked",
    name: "Blocked",
    color: "red",
    icon: "status-canceled",
    sortOrder: 3,
    isDefault: false,
    canCreate: false,
    columnActions: [],
  },
  {
    id: "in-review",
    name: "In Review",
    color: "yellow",
    icon: "status-review",
    sortOrder: 4,
    isDefault: false,
    canCreate: false,
    columnActions: [],
  },
  {
    id: "done",
    name: "Done",
    color: "green",
    icon: "status-done",
    sortOrder: 5,
    isDefault: false,
    canCreate: false,
    columnActions: ["archive_all"],
  },
];

const defaultStatusIds = new Set(DEFAULT_STATUSES.map((status) => status.id));
const isOnlyDefaultStatuses = (statuses: StoredStatus[]) => statuses.every((status) => defaultStatusIds.has(status.id));

// Retained reads can run on a new project before any write-capable operation.
export const previewTicketStatuses = async (storage: ExtensionStorageApi) => {
  const [statuses, seeded] = await Promise.all([indexedStatuses(storage), storage.get(STATUS_SEED_MARKER)]);
  return !seeded && isOnlyDefaultStatuses(statuses) ? DEFAULT_STATUSES : statuses;
};

// Idempotent: seeds the default board columns only when the project has none yet.
export const seedDefaultStatuses = async (storage: ExtensionStorageApi) => {
  const pending = statusSeedPromises.get(storage);
  if (pending) return pending;

  const promise = (async () => {
    const [existing, seeded] = await Promise.all([readStatusDefinitions(storage), storage.get(STATUS_SEED_MARKER)]);
    if (seeded || (existing.length > 0 && !isOnlyDefaultStatuses(existing))) {
      if (!seeded) await storage.set(STATUS_SEED_MARKER, true);
      return existing;
    }

    await Promise.all(DEFAULT_STATUSES.map((seed) => putStatus(storage, seed)));
    await storage.set(STATUS_SEED_MARKER, true);
    return sortedBySortOrder(await readStatusDefinitions(storage));
  })();
  statusSeedPromises.set(storage, promise);
  try {
    return await promise;
  } finally {
    statusSeedPromises.delete(storage);
  }
};

const option = (
  id: string,
  name: string,
  color: string,
  sortOrder: number,
  icon: string | null = null,
): StoredTagOption => ({
  id,
  name,
  color,
  sortOrder,
  icon,
  description: null,
});

type TagSeed = () => StoredTag;

export const DEFAULT_TAGS: TagSeed[] = [
  () => ({
    id: "default-priority",
    name: "Priority",
    type: "single_select",
    sortOrder: 0,
    options: [
      option("default-priority-low", "Low", "gray", 0, "level-low"),
      option("default-priority-medium", "Medium", "blue", 1, "level-mid"),
      option("default-priority-high", "High", "orange", 2, "level-high"),
      option("default-priority-urgent", "Urgent", "red", 3, "flame"),
    ],
  }),
  () => ({
    id: "default-type",
    name: "Type",
    type: "single_select",
    sortOrder: 1,
    options: [
      option("default-type-bug", "Bug", "red", 0, "bug"),
      option("default-type-feature", "Feature", "green", 1, "sparkles"),
      option("default-type-chore", "Chore", "gray", 2, "wrench"),
    ],
  }),
  () => ({
    id: "default-complexity",
    name: "Complexity",
    type: "single_select",
    sortOrder: 2,
    options: [
      option("default-complexity-simple", "Simple", "green", 0, "level-low"),
      option("default-complexity-moderate", "Moderate", "yellow", 1, "level-high"),
      option("default-complexity-complex", "Complex", "red", 2, "level-xhigh"),
    ],
  }),
];

const defaultTagIds = new Set(DEFAULT_TAGS.map((seed) => seed().id));
const isOnlyDefaultTags = (tags: StoredTag[]) => tags.every((tag) => defaultTagIds.has(tag.id));

const missingDefaultTags = (existing: StoredTag[]) => {
  if (!isOnlyDefaultTags(existing)) return [];
  const existingIds = new Set(existing.map((tag) => tag.id));
  return DEFAULT_TAGS.map((seed) => seed()).filter((tag) => !existingIds.has(tag.id));
};

export const previewTicketTags = async (storage: ExtensionStorageApi) => {
  const [tags, seeded] = await Promise.all([indexedTags(storage), storage.get(TAG_SEED_MARKER)]);
  return sortedBySortOrder(seeded ? tags : [...tags, ...missingDefaultTags(tags)]);
};

export const seedDefaultTags = async (storage: ExtensionStorageApi) => {
  const pending = tagSeedPromises.get(storage);
  if (pending) return pending;

  const promise = (async () => {
    const [existing, seeded] = await Promise.all([readTagDefinitions(storage), storage.get(TAG_SEED_MARKER)]);
    if (seeded) return sortedBySortOrder(existing);

    const missing = missingDefaultTags(existing);
    await Promise.all(missing.map((tag) => putTag(storage, tag)));
    await storage.set(TAG_SEED_MARKER, true);
    return sortedBySortOrder(missing.length ? await readTagDefinitions(storage) : existing);
  })();
  tagSeedPromises.set(storage, promise);
  try {
    return await promise;
  } finally {
    tagSeedPromises.delete(storage);
  }
};

/** Finish default writes before a caller pins its query revision. */
export const ensureDefaultStatuses = async (storage: ExtensionStorageApi) => {
  if (!(await storage.get(STATUS_SEED_MARKER))) await seedDefaultStatuses(storage);
};

/** Finish default writes before a caller pins its query revision. */
export const ensureDefaultTags = async (storage: ExtensionStorageApi) => {
  if (!(await storage.get(TAG_SEED_MARKER))) await seedDefaultTags(storage);
};
