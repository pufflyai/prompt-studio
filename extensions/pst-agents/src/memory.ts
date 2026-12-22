import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { memoryCategories } from "./memory-categories";
import { loadAgent } from "./profiles";
import {
  address,
  markdownFile,
  memoryKey,
  newItem,
  normalizeMarkdown,
  readMarkdown,
  metadata as recordMetadata,
  requireRecord,
  StaleRevision,
  saveRecords,
  stageMarkdown,
} from "./storage";

const maxEntries = 128;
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

const entryInfo = z.strictObject({
  entryId,
  category: z.enum(memoryCategories).optional(),
  provenance: z.array(source).min(1).max(4),
  length: z.number().int().positive(),
});
const entryInput = entryInfo.omit({ length: true }).extend({ content: z.string().min(1).max(20_000) });
const operationsSchema = z
  .array(
    z.discriminatedUnion("kind", [
      entryInput.extend({ kind: z.literal("add") }),
      entryInput.extend({ kind: z.literal("replace") }),
      z.strictObject({ kind: z.literal("categorize"), entryId, category: z.enum(memoryCategories) }),
      z.strictObject({ kind: z.literal("remove"), entryId }),
    ]),
  )
  .min(1)
  .max(maxEntries);

export type MemoryOperation = z.infer<typeof operationsSchema>[number];

const revisionSchema = z.strictObject({
  agentId: z.string(),
  revision: z.string(),
  createdAt: z.string(),
  used: z.number().int().nonnegative(),
  entries: z.array(entryInfo),
  previousRevision: z.string().optional(),
  restoredFrom: z.string().optional(),
});
type Entry = z.infer<typeof entryInput>;

export async function readMemory(storage: ExtensionStorageApi, agentId: string, revision?: string) {
  const selected = revision ?? (await loadAgent(storage, agentId)).agent.memoryRevision;
  const record = requireRecord(
    await storage.records.get(address(storage.records, memoryKey(selected))),
    "Memory revision not found.",
  );
  const metadata = revisionSchema.parse(recordMetadata(record));
  if (metadata.agentId !== agentId) throw new Error("Memory revision not found.");
  const markdown = await readMarkdown(storage, markdownFile(record));
  let start = 0;
  const entries = metadata.entries.map(({ length, ...entry }) => {
    const content = markdown.slice(start, start + length);
    start += length + 2;
    return { ...entry, content };
  });
  return { ...metadata, entries, markdown };
}

export async function stageMemory(
  storage: ExtensionStorageApi,
  observed: Awaited<ReturnType<typeof loadAgent>>,
  entries: Entry[],
  restoredFrom?: string,
) {
  if (entries.length > maxEntries) throw new Error(`Keep at most ${maxEntries} memory entries.`);
  const markdown = entries.map(({ content }) => content).join("\n\n");
  const used = Array.from(markdown).length;
  if (new Set(entries.map(({ content }) => content)).size !== entries.length) {
    throw new Error("Project memory already contains identical text.");
  }

  const { agent } = observed;
  const asset = await stageMarkdown(storage, markdown);
  const revision = crypto.randomUUID();
  const metadata = {
    agentId: agent.id,
    revision,
    createdAt: new Date().toISOString(),
    used,
    entries: entries.map(({ content, ...entry }) => ({ ...entry, length: content.length })),
    previousRevision: agent.memoryRevision,
    ...(restoredFrom ? { restoredFrom } : {}),
  };
  return { observed, asset, metadata, result: { ...metadata, entries, markdown } };
}

function editEntry(entries: Map<string, Entry>, operation: MemoryOperation) {
  const { entryId, kind } = operation;
  const previous = entries.get(entryId);
  if (kind === "add" ? !!previous : !previous) {
    throw new Error(`Memory entry ${entryId} ${kind === "add" ? "already exists" : "was not found"}.`);
  }
  if (kind === "remove") {
    entries.delete(entryId);
    return;
  }
  if (kind === "categorize") {
    entries.set(entryId, { ...previous!, category: operation.category });
    return;
  }
  const content = normalizeMarkdown(operation.content);
  if (!content.trim()) throw new Error("Memory entries need text.");
  const category = operation.category ?? previous?.category;
  entries.set(entryId, { entryId, content, provenance: operation.provenance, ...(category ? { category } : {}) });
}

export async function planMemory(
  storage: ExtensionStorageApi,
  agentId: string,
  expectedRevision: string,
  input: unknown,
) {
  const operations = operationsSchema.parse(input);
  if (
    operations.some(
      (op) =>
        (op.kind === "add" || op.kind === "replace") &&
        op.provenance.some((source) => source.kind === "approved-learning"),
    )
  )
    throw new Error("Only entries saved from approved proposals keep approved-learning provenance.");
  const observed = await loadAgent(storage, agentId);
  if (observed.agent.memoryRevision !== expectedRevision) throw new StaleRevision();
  const current = await readMemory(storage, agentId, expectedRevision);
  const entries = new Map(current.entries.map((entry) => [entry.entryId, entry]));
  if (new Set(operations.map((operation) => operation.entryId)).size !== operations.length) {
    throw new Error("A memory batch can change each entry only once.");
  }
  for (const operation of operations) editEntry(entries, operation);
  return stageMemory(storage, observed, [...entries.values()]);
}

async function publishMemory(
  storage: ExtensionStorageApi,
  prepared: Awaited<ReturnType<typeof stageMemory>>,
  verifyAdmission?: () => Promise<void>,
) {
  await verifyAdmission?.();
  const {
    observed: { record },
    metadata,
    asset,
  } = prepared;
  await saveRecords(storage, [
    { target: record, set: { "/memoryRevision": metadata.revision } },
    { target: newItem(storage.records, memoryKey(metadata.revision)), replace: metadata, asset },
  ]);
  return prepared.result;
}

export async function applyMemory(
  storage: ExtensionStorageApi,
  agentId: string,
  expectedRevision: string,
  input: unknown,
  verifyAdmission?: () => Promise<void>,
) {
  return publishMemory(storage, await planMemory(storage, agentId, expectedRevision, input), verifyAdmission);
}

export async function rollbackMemory(
  storage: ExtensionStorageApi,
  agentId: string,
  expectedRevision: string,
  fromRevision: string,
  verifyAdmission?: () => Promise<void>,
) {
  const observed = await loadAgent(storage, agentId);
  if (observed.agent.memoryRevision !== expectedRevision) throw new StaleRevision();
  const prior = await readMemory(storage, agentId, fromRevision);
  return publishMemory(storage, await stageMemory(storage, observed, prior.entries, fromRevision), verifyAdmission);
}
