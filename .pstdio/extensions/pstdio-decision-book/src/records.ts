import { projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionContextBase, ExtensionStorageApi, RecordView } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { contentJson } from "./content";
import type { Operation } from "./model";

export interface Amendment {
  id: string;
  workspaceId: string;
  title: string;
  reason: string;
  baseRevision: string;
  operations: Operation[];
  reviewedDigest: string | null;
  appliedRevision: string | null;
  application?: { beforeDigest: string; afterDigest: string };
  createdAt: string;
  updatedAt: string;
}
export interface SubmissionProof {
  kind: "finding" | "suggestion";
  id: string;
}

export interface Draft {
  id: string;
  workspaceId: string;
  chapter: number;
  values: Record<string, unknown>;
  editId?: string;
  submissionId?: string;
  submissionInvocationId?: string;
  submissionStatus?: "writing" | "confirmed" | "unconfirmed";
  submissionProof?: SubmissionProof;
  revision?: string;
}
export const digest = (value: unknown) => new Bun.CryptoHasher("sha256").update(contentJson(value)).digest("hex");
export const amendmentDigest = (amendment: Amendment) =>
  digest({
    title: amendment.title,
    reason: amendment.reason,
    operations: amendment.operations,
  });
export const changed = { extensionId: "pstdio.decision-book", id: "changed", kind: "event" as const };
export const announce = async (ctx: ExtensionContextBase, workspaceId: string) => {
  await ctx.events.emit(changed, { workspaceId });
};

export const bookKinds = {
  draft: { upgrade: { prefix: "draft/" } },
  decision: { upgrade: { prefix: "decision/" } },
  suggestion: { upgrade: { prefix: "suggestion/" } },
  conflict: { upgrade: { prefix: "conflict/" } },
  finding: { upgrade: { prefix: "finding/" } },
};
type Kind = keyof typeof bookKinds;
const reference = z.object({ sha256: z.string(), byteLength: z.number(), mediaType: z.string() });
const changedRecord = () => new Error("The record changed. Reload before saving.");
const revisionOf = (row?: RecordView) => (row ? digest([row.id, row.value]) : "absent");

// A chapter can be discarded and drafted again. Imported ordered deletes are permanent.
async function address(storage: ExtensionStorageApi, kind: Kind, key: string) {
  const id = projectRecordId(storage.records.projectId, `${kind}/${key}`);
  if (kind !== "draft") return id;
  const deletion = await storage.records.deletion(id);
  if (deletion === "pending") throw new Error("Wait for the previous draft removal to sync.");
  return deletion === "deleted" ? `draft/${key}` : id;
}

async function decode<T>(storage: ExtensionStorageApi, kind: Kind, row: RecordView) {
  if (row.kind !== kind) throw new Error("Unexpected decision book record kind.");
  if (row.value.discarded === true) return undefined;
  const value = row.value.$asset
    ? await new Response(await storage.assets.read(reference.parse(row.value.$asset))).json()
    : row.value.value;
  const { id } = z.object({ id: z.string() }).parse(value);
  if ((await address(storage, kind, id)) !== row.id) throw new Error("Unexpected decision book record identity.");
  return value as T;
}

export const readRecord = async <T>(storage: ExtensionStorageApi, kind: Kind, id: string) => {
  const row = await storage.records.get(await address(storage, kind, id));
  return { record: { revision: revisionOf(row) }, value: row ? await decode<T>(storage, kind, row) : undefined };
};

// Stage the whole document. Merging individual fields of two histories could produce an invalid decision.
export const recordEdit = async <T extends { id: string }>(
  storage: ExtensionStorageApi,
  kind: Kind,
  value: T,
  expectedRevision?: string,
) => {
  const id = await address(storage, kind, value.id);
  const current = await storage.records.get(id);
  if (
    (current && current.kind !== kind) ||
    (expectedRevision !== undefined && revisionOf(current) !== expectedRevision)
  )
    throw changedRecord();
  const generation = crypto.randomUUID();
  const source = new Blob([JSON.stringify(value)], { type: "application/json" });
  const asset = await storage.assets.stage({ operationId: generation, source });
  await storage.assets.verifyComplete([asset]);
  return { id, kind, at: current?.at ?? null, replace: { generation, $asset: asset } };
};
export const commitEdits = async (
  storage: ExtensionStorageApi,
  items: Awaited<ReturnType<typeof recordEdit>>[],
  operationId: string = crypto.randomUUID(),
) => {
  const outcome = await storage.records.commit({
    operationId,
    conditional: true,
    localGuards: items.map(({ id, at }) => ({ id, at })),
    edits: items.map(({ id, kind, replace }) => ({ id, kind, replace })),
  });
  if (outcome.state === "refused") throw changedRecord();
};
export const saveRecord = async <T extends { id: string }>(
  storage: ExtensionStorageApi,
  kind: Kind,
  value: T,
  expectedRevision?: string,
  operationId?: string,
) => {
  await commitEdits(storage, [await recordEdit(storage, kind, value, expectedRevision)], operationId);
  return value;
};
export async function listEntries<T>(storage: ExtensionStorageApi, kind: Kind) {
  const entries: { value: T; record: { revision: string } }[] = [];
  let after: string | undefined;
  do {
    const page = await storage.records.query({ kind, limit: 100, after });
    for (const row of page.rows) {
      const value = await decode<T>(storage, kind, row);
      if (value !== undefined) entries.push({ value, record: { revision: revisionOf(row) } });
    }
    after = page.next ?? undefined;
  } while (after);
  return entries;
}
export const listRecords = async <T>(storage: ExtensionStorageApi, kind: Kind) =>
  (await listEntries<T>(storage, kind)).map(({ value }) => value);
export const deleteRecord = async (
  storage: ExtensionStorageApi,
  kind: Kind,
  key: string,
  expectedRevision?: string,
) => {
  const id = await address(storage, kind, key);
  const current = await storage.records.get(id);
  if (
    (current && current.kind !== kind) ||
    (expectedRevision !== undefined && revisionOf(current) !== expectedRevision)
  )
    throw changedRecord();
  if (!current) return;
  const outcome = await storage.records.commit({
    operationId: crypto.randomUUID(),
    conditional: true,
    observed: current.at,
    localGuards: [{ id, at: current.at }],
    edits: [
      kind === "draft"
        ? { kind, id, replace: { discarded: true, generation: crypto.randomUUID() } }
        : { kind, id, delete: true },
    ],
  });
  if (outcome.state === "refused") throw changedRecord();
};
