import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { categoryList, defaultCategories } from "./memory-categories";
import { editMemory, entryInfo, maxEntries } from "./memory-edits";
import { loadAgent } from "./profiles";
import { memoryKey, readMarkdown, requireRecord, StaleRevision, saveRecords, stageMarkdown } from "./storage";

export type { MemoryOperation } from "./memory-edits";

const revisionSchema = z.strictObject({
  agentId: z.string(),
  revision: z.string(),
  createdAt: z.string(),
  used: z.number().int().nonnegative(),
  entries: z.array(entryInfo),
  categories: categoryList.default(defaultCategories),
  previousRevision: z.string().optional(),
  restoredFrom: z.string().optional(),
});
export async function readMemory(storage: ExtensionStorageApi, agentId: string, revision?: string) {
  const selected = revision ?? (await loadAgent(storage, agentId)).agent.memoryRevision;
  const record = requireRecord(
    await storage.records.read(storage.records.id(memoryKey(selected))),
    "Memory revision not found.",
  );
  const metadata = revisionSchema.parse(record.value);
  if (metadata.agentId !== agentId) throw new Error("Memory revision not found.");
  const markdown = await readMarkdown(storage, record.asset);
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
  { entries, categories }: ReturnType<typeof editMemory>,
  createdAt: string,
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
    createdAt,
    used,
    categories,
    entries: entries.map(({ content, ...entry }) => ({ ...entry, length: content.length })),
    previousRevision: agent.memoryRevision,
    ...(restoredFrom ? { restoredFrom } : {}),
  };
  return { observed, asset, metadata, result: { ...metadata, entries, markdown } };
}

export async function planMemory(
  storage: ExtensionStorageApi,
  agentId: string,
  expectedRevision: string,
  input: unknown,
) {
  const observed = await loadAgent(storage, agentId);
  if (observed.agent.memoryRevision !== expectedRevision) throw new StaleRevision();
  const current = await readMemory(storage, agentId, expectedRevision);
  const now = new Date().toISOString();
  return stageMemory(storage, observed, editMemory(current, input, now), now);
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
    { recordId: record.recordId, expectedRevision: record.revision, set: { "/memoryRevision": metadata.revision } },
    { recordId: storage.records.id(memoryKey(metadata.revision)), replace: metadata, asset },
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
  const restored = await stageMemory(storage, observed, prior, new Date().toISOString(), fromRevision);
  return publishMemory(storage, restored, verifyAdmission);
}
