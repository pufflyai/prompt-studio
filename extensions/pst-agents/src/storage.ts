import type {
  AssetReference,
  ExtensionStorageApi,
  StorageGroup,
  StoragePredicate,
  StorageRecord,
  StorageSaveOutcome,
} from "@pstdio/sdk/extensions";

export async function hash(input: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A run's ID follows from its request key, so Activity knows it before the request is accepted. */
export const wakeRunId = (agentId: string, key: string) => hash(JSON.stringify([agentId, key]));

export const agentKey = (id: string) => `agent:${id}`;
export const identityKey = (id: string) => `identity:${id}`;
export const memoryKey = (id: string) => `memory:${id}`;
export const runKey = (id: string) => `run:${id}`;

export class StaleRevision extends Error {
  constructor() {
    super("The saved revision changed. Reload and apply your edits to the current revision.");
  }
}

export function requireSaved(outcome: StorageSaveOutcome | null) {
  if (!outcome || outcome.state === "refused") throw new StaleRevision();
  if (outcome.state !== "saved-locally" && outcome.state !== "synced") {
    throw new Error("The project did not confirm the save. Read the current saved state before trying again.");
  }
}

export function saveRecords(storage: ExtensionStorageApi, edits: StorageGroup["edits"]) {
  return storage.records.commit({ operationId: crypto.randomUUID(), edits }).then(requireSaved);
}

export function requireRecord(record: StorageRecord, message: string) {
  if (!record.exists || record.deleted) throw new Error(message);
  return record;
}

export async function stageMarkdown(storage: ExtensionStorageApi, markdown: string) {
  const asset = await storage.assets.stage({
    operationId: crypto.randomUUID(),
    source: new Blob([markdown], { type: "text/markdown" }),
  });
  await storage.assets.verifyComplete([asset]);
  return asset;
}

export async function readMarkdown(storage: ExtensionStorageApi, asset: AssetReference | null) {
  if (!asset) throw new Error("The saved Markdown file is unavailable.");
  const stream = await storage.assets.read(asset);
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await new Response(stream).arrayBuffer());
}

export function normalizeMarkdown(markdown: string) {
  if (markdown.includes("\0") || /[\uD800-\uDFFF]/u.test(markdown))
    throw new Error("Markdown must contain valid Unicode text.");
  return markdown.replace(/\r\n?/g, "\n").normalize("NFC");
}

export function limitPage(limit = 50) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error("Choose a page size between 1 and 200.");
  return limit;
}

export async function readRecordPage(
  storage: ExtensionStorageApi,
  index: string,
  input: { limit?: number; cursor?: string; where?: StoragePredicate },
) {
  const page = await storage.records.query({ ...input, index, limit: limitPage(input.limit), fields: [] });
  const items = await Promise.all(page.records.map(({ recordId }) => storage.records.read(recordId)));
  return { items: items.filter((record) => !record.deleted).map(({ value }) => value), nextCursor: page.cursor };
}
