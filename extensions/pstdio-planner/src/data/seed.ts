import { projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { sortedBySortOrder } from "../utils/sort";
import {
  definitionEdit,
  readStatusDefinitions,
  readTagDefinitions,
  STATUSES_COLLECTION,
  TAGS_COLLECTION,
} from "./definition-query";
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

const markerId = (storage: ExtensionStorageApi, key: string) => projectRecordId(storage.records.projectId, key);

const isSeeded = async (storage: ExtensionStorageApi, key: string) =>
  (await storage.records.get(markerId(storage, key)))?.value.value === true;

const missingDefaults = <T extends StoredStatus | StoredTag>(existing: T[], defaults: T[]) => {
  const ids = new Set(existing.map((item) => item.id));
  if (existing.some((item) => !defaults.some((seed) => seed.id === item.id))) return [];
  return defaults.filter((item) => !ids.has(item.id));
};

// Save every missing default and the completion marker together. Concurrent
// workers that observe a stale marker read the winning definitions again.
const seed = async <T extends StoredStatus | StoredTag>(
  storage: ExtensionStorageApi,
  kind: typeof STATUSES_COLLECTION | typeof TAGS_COLLECTION,
  key: string,
  defaults: T[],
  read: (storage: ExtensionStorageApi) => Promise<T[]>,
  pending: WeakMap<ExtensionStorageApi, Promise<T[]>>,
) => {
  const active = pending.get(storage);
  if (active) return active;
  const { records } = storage;
  const id = markerId(storage, key);
  const run = (async () => {
    const attempts = 5;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const marker = await records.query({ kind: "setting", where: { id }, limit: 1 });
      const existing = await read(storage);
      if (marker.rows[0]?.value.value === true) return sortedBySortOrder(existing);
      const missing = missingDefaults(existing, defaults);
      try {
        const result = await records.commit({
          operationId: records.ids.create(),
          observed: marker.at,
          conditional: true,
          edits: [
            ...missing.map((item) => definitionEdit(storage, kind, item)),
            { kind: "setting", id, replace: { value: true } },
          ],
        });
        if (result.state === "refused") continue;
      } catch (error) {
        // Joining a relay can replace the epoch before this conditional write.
        // Re-read both the marker and definitions so an incoming customization wins.
        if (error instanceof Error && error.message === "observation_expired" && attempt + 1 < attempts) continue;
        throw error;
      }
      return sortedBySortOrder(await read(storage));
    }
    throw new Error("Could not initialize Planner properties because the definitions kept changing");
  })();
  pending.set(storage, run);
  try {
    return await run;
  } finally {
    pending.delete(storage);
  }
};

export const seedDefaultStatuses = (storage: ExtensionStorageApi) =>
  seed(storage, STATUSES_COLLECTION, STATUS_SEED_MARKER, DEFAULT_STATUSES, readStatusDefinitions, statusSeedPromises);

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

const defaultTags = () => DEFAULT_TAGS.map((create) => create());
export const previewTicketTags = async (storage: ExtensionStorageApi) => {
  const [tags, seeded] = await Promise.all([readTagDefinitions(storage), isSeeded(storage, TAG_SEED_MARKER)]);
  return sortedBySortOrder(seeded ? tags : [...tags, ...missingDefaults(tags, defaultTags())]);
};

export const seedDefaultTags = (storage: ExtensionStorageApi) =>
  seed(storage, TAGS_COLLECTION, TAG_SEED_MARKER, defaultTags(), readTagDefinitions, tagSeedPromises);

/** Finish default writes before a caller pins its query revision. */
export const ensureDefaultStatuses = async (storage: ExtensionStorageApi) => {
  if (!(await isSeeded(storage, STATUS_SEED_MARKER))) await seedDefaultStatuses(storage);
};

/** Finish default writes before a caller pins its query revision. */
export const ensureDefaultTags = async (storage: ExtensionStorageApi) => {
  if (!(await isSeeded(storage, TAG_SEED_MARKER))) await seedDefaultTags(storage);
};
