import { projectRecordId } from "@pstdio/sdk/data";
import type {
  AssetReference,
  ExtensionStorageApi,
  JsonObject,
  RecordEdit,
  RecordOutcome,
  Records,
  RecordView,
} from "@pstdio/sdk/extensions";
import { z } from "zod";
import { supervisorStorage } from "./indexes";

export const address = (records: Records, key: string) => projectRecordId(records.projectId, key);

export function newItem(records: Records, key: string) {
  const kind = Object.entries(supervisorStorage.kinds).find(([, definition]) =>
    key.startsWith(definition.upgrade.prefix),
  )?.[0];
  if (!kind) throw new Error("Unrecognized Supervisor record key.");
  return { id: address(records, key), kind, at: null };
}

type Target = RecordView | ReturnType<typeof newItem>;
export type SupervisorEdit = { target: Target } & (
  | { replace: JsonObject; asset?: AssetReference }
  | { set: JsonObject }
  | { remove: true }
);

export const metadata = ({ value }: RecordView) => {
  const { $asset, ...data } = value;
  return data;
};

const pointer = z.object({ sha256: z.string(), byteLength: z.number(), mediaType: z.string() });
export const markdownFile = (record: RecordView) => (record.value.$asset ? pointer.parse(record.value.$asset) : null);

function recordEdit(edit: SupervisorEdit): RecordEdit {
  const { id, kind } = edit.target;
  if ("remove" in edit) return { id, kind, delete: true };
  if ("set" in edit) return { id, kind, set: edit.set };
  const file = edit.asset ?? ("value" in edit.target && edit.target.value.$asset);
  return { id, kind, replace: { ...edit.replace, ...(file && { $asset: file }) } };
}

export function commitChanges(storage: ExtensionStorageApi, changes: SupervisorEdit[], guards: RecordView[] = []) {
  return storage.records.commit({
    operationId: crypto.randomUUID(),
    localGuards: [...guards, ...changes.map((change) => change.target)].map(({ id, at }) => ({ id, at })),
    conditional: true,
    edits: changes.map(recordEdit),
  });
}

export async function saveRecords(storage: ExtensionStorageApi, changes: SupervisorEdit[], guards?: RecordView[]) {
  requireSaved(await commitChanges(storage, changes, guards));
}

export function requireRecord(record: RecordView | undefined, message: string) {
  if (!record || record.value.retired === true) throw new Error(message);
  return record;
}
export async function hash(input: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const agentKey = (id: string) => `agent:${id}`;
export const identityKey = (id: string) => `identity:${id}`;
export const memoryKey = (id: string) => `memory:${id}`;
export const runKey = (id: string) => `run:${id}`;

export class StaleRevision extends Error {
  constructor() {
    super("The saved revision changed. Reload and apply your edits to the current revision.");
  }
}

export function requireSaved(outcome: RecordOutcome) {
  if (outcome.state === "refused") throw new StaleRevision();
  if (outcome.state !== "saved-locally" && outcome.state !== "synced") {
    throw new Error("The project did not confirm the save. Read the current saved state before trying again.");
  }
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

const orders = {
  agents: "name",
  "agent-runs": "createdAt",
  "memory-revisions": "createdAt",
  routines: "nextDueAt",
  "routine-occurrences": "dueAt",
} as const;

// Confirm one bounded page before returning it. Owners can delete a routine
// and its occurrences between the indexed read and loading their prompts.
export async function liveRows(records: Records, rows: RecordView[]) {
  if (!rows.length) return [];
  const current = await records.getMany(rows.map((row) => row.id));
  return current.filter(
    (row, index): row is RecordView => !!row && row.kind === rows[index]?.kind && row.rev === rows[index]?.rev,
  );
}

export const sameRecord = (before: RecordView, after: RecordView | undefined) =>
  before.id === after?.id && before.rev === after.rev && JSON.stringify(before.value) === JSON.stringify(after.value);

export async function readRecordPage(
  storage: ExtensionStorageApi,
  kind: keyof typeof orders,
  input: { limit?: number; cursor?: string; where: Record<string, string> },
) {
  const limit = limitPage(input.limit);
  const items: JsonObject[] = [];
  let after = input.cursor;
  do {
    const page = await storage.records.query({
      kind,
      orderBy: orders[kind],
      desc: ["createdAt", "dueAt"].includes(orders[kind]),
      where: input.where,
      after,
      limit: Math.min(100, limit - items.length),
    });
    for (const { value } of await liveRows(storage.records, page.rows)) {
      if (kind === "agents" && value.deleting === true) continue;
      if (kind === "memory-revisions" && value.pendingLearning === true) continue;
      const { $asset, ...metadata } = value;
      items.push(metadata);
    }
    after = page.next ?? undefined;
  } while (after && items.length < limit);
  return { items, nextCursor: after ?? null };
}
