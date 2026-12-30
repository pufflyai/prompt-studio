import { z } from "zod";
import { categoryId, categoryList, groupMemories, type MemoryCategory } from "./memory-categories";
import { normalizeMarkdown } from "./storage";

export const maxEntries = 128;
const entryId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const source = z
  .strictObject({
    // Entries approved before memory proposals were removed keep "approved-learning".
    kind: z.enum(["user-authored", "correction", "verified-fact", "approved-learning"]),
    sessionId: z.string().min(1).max(100).optional(),
    requestId: z.string().min(1).max(100).optional(),
    messageId: z.string().min(1).max(100).optional(),
  })
  .refine(
    ({ sessionId, requestId, messageId }) => (!requestId || !!sessionId) && (!messageId || !!requestId),
    "A request needs a session and a message needs a request.",
  );

const entryFields = z.strictObject({
  entryId,
  category: categoryId.optional(),
  provenance: z.array(source).min(1).max(4),
});
export const entryInfo = entryFields.extend({
  createdAt: z.iso.datetime().optional(),
  editedAt: z.iso.datetime().optional(),
  length: z.number().int().positive(),
});
const entryInput = entryFields.extend({ content: z.string().min(1).max(20_000) });
const operationsSchema = z
  .array(
    z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("set-categories"), categories: categoryList }),
      entryInput.extend({ kind: z.literal("add") }),
      entryInput.extend({ kind: z.literal("replace") }),
      z.strictObject({ kind: z.literal("categorize"), entryId, category: categoryId }),
      z.strictObject({ kind: z.literal("remove"), entryId }),
    ]),
  )
  .min(1)
  .max(maxEntries + 1);

export type MemoryOperation = z.infer<typeof operationsSchema>[number];

type Entry = Omit<z.infer<typeof entryInfo>, "length"> & { content: string };

function editEntry(
  entries: Map<string, Entry>,
  operation: Exclude<MemoryOperation, { kind: "set-categories" }>,
  now: string,
) {
  const { entryId, kind } = operation;
  const previous = entries.get(entryId);
  if (kind === "add" ? !!previous : !previous) {
    throw new Error(`Memory entry ${entryId} ${kind === "add" ? "already exists" : "was not found"}.`);
  }
  if (kind === "remove") {
    entries.delete(entryId);
    return;
  }
  const category = operation.category ?? previous?.category;
  const categoryChanged = (category ?? "general") !== (previous?.category ?? "general");
  if (kind === "categorize") {
    entries.set(entryId, { ...previous!, category, ...(categoryChanged ? { editedAt: now } : {}) });
    return;
  }
  const content = normalizeMarkdown(operation.content);
  if (!content.trim()) throw new Error("Memory entries need text.");
  entries.set(entryId, {
    ...(previous ?? { createdAt: now }),
    entryId,
    content,
    provenance: operation.provenance,
    ...(category ? { category } : {}),
    ...(previous && (categoryChanged || content !== previous.content) ? { editedAt: now } : {}),
  });
}

export function editMemory(current: { entries: Entry[]; categories: MemoryCategory[] }, input: unknown, now: string) {
  const operations = operationsSchema.parse(input);
  if (
    operations.some(
      (op) =>
        (op.kind === "add" || op.kind === "replace") &&
        op.provenance.some((source) => source.kind === "approved-learning"),
    )
  )
    throw new Error("Only entries saved from approved proposals keep approved-learning provenance.");
  const entries = new Map(current.entries.map((entry) => [entry.entryId, entry]));
  const changed = new Set<string>();
  let updated: MemoryCategory[] | undefined;
  for (const operation of operations) {
    if (operation.kind === "set-categories") {
      if (updated) throw new Error("A memory batch can set categories only once.");
      updated = operation.categories;
      continue;
    }
    if (changed.has(operation.entryId)) throw new Error("A memory batch can change each entry only once.");
    changed.add(operation.entryId);
    editEntry(entries, operation, now);
  }
  const result = { entries: [...entries.values()], categories: updated ?? current.categories };
  groupMemories(result.categories, result.entries);
  return result;
}
