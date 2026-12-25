import { isAbsolute, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { LegacyRecordSource, stageSqliteCore } from "pst-db";
import { createSqliteCoreServices } from "pst-db/sqlite";
import { readTextDocumentSeed } from "pst-sync/text";
import { coversImportedText, type Store } from "pstdio-records";
import * as Y from "yjs";
import { z } from "zod";
import {
  encodeProjectionCheckpoint,
  normalizeProjectionAddress,
  projectionDigest,
  recordProjectionId,
} from "../record-storage/projection-checkpoint";
import { createProjectionFiles } from "../record-storage/projection-files";
import { recordId, requestHash } from "../records/identity";
import { createArtifactProjectionImport } from "./artifacts";
import type { RecordPlan } from "./record-stage";

type Target = Parameters<NonNullable<Parameters<typeof stageSqliteCore>[2]>>[0];
type Row =
  ReturnType<LegacyRecordSource["projections"]> extends AsyncGenerator<infer R> ? Extract<R, { type: "text" }> : never;
const physical = z.tuple([z.enum(["workspace-file", "artifact-file"]), z.string().min(1), z.string().min(1)]);
const binding = (plan: RecordPlan, row: Row, store: Store) => {
  const [, root, path] = physical.parse(JSON.parse(row.copy));
  const owner = plan.owners.find((o) => o.id === row.ownerId);
  if (!owner || !isAbsolute(root) || resolve(root) !== root) throw new Error("Invalid legacy projection address");
  const ownerId = canonicalExtensionId(owner.extensionId);
  const address = normalizeProjectionAddress({
    owner: { projectId: plan.projectId, ownerId },
    itemId: row.itemId,
    textPath: row.textPath,
    root,
    path,
  });
  const item = store.get(recordId(ownerId, row.itemId));
  const graph = item?.optimisticTexts?.[row.textPath] ?? item?.texts?.[row.textPath];
  if (
    !item ||
    item.vdeleted ||
    !graph ||
    !store.schema[item.kind]?.text?.includes(row.textPath) ||
    address.path !== path
  )
    throw new Error("Unresolved legacy projection source");
  return { address, graph };
};
const readState = async (bytes: Uint8Array) => {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, bytes);
    if (doc.store.pendingDs || doc.store.pendingStructs || doc.share.has("t"))
      throw new Error("Incomplete legacy projection history");
    const seed = await readTextDocumentSeed(doc);
    return { generation: seed.id, contentSha256: projectionDigest(doc.getText("content").toString()) };
  } finally {
    doc.destroy();
  }
};

const prepare = async (plan: RecordPlan, row: Row, store: Store, writing: boolean) => {
  const { address, graph } = binding(plan, row, store);
  const source = await readState(Buffer.from(graph, "base64"));
  const files = createProjectionFiles(plan.storageRoot);
  const checkpoint = async (state: Uint8Array | null, revision: string) => {
    const snapshot = state ? await readState(state) : null;
    if (
      state &&
      (snapshot?.generation !== source.generation || !coversImportedText(graph, Buffer.from(state).toString("base64")))
    )
      throw new Error("Unrelated legacy projection history");
    const encoded = encodeProjectionCheckpoint(address, {
      state,
      contentSha256: snapshot?.contentSha256 ?? null,
      revision,
      generation: row.generation ?? source.generation,
    });
    if (writing) await files.write(address, encoded);
    await files.read(address, encoded.sha256);
    return encoded.sha256;
  };
  return {
    project_id: plan.projectId,
    item_id: recordProjectionId(address),
    root: address.root,
    path: address.path,
    baseline_sha256: await checkpoint(row.baseline, String(row.revision)),
    pending_sha256: row.pending ? await checkpoint(row.pending, projectionDigest(row.pending)) : null,
  };
};

const progress = z.strictObject({
  signature: z.string().regex(/^[a-f0-9]{64}$/),
  checksum: z.string(),
  copied: z.number().int().safe().nonnegative(),
});
export const stageProjections = async (target: Target, plan: RecordPlan, store: Store) => {
  const { sqlite } = target;
  const { projectId } = plan;
  const metadata = createSqliteCoreServices(target.db).projections;
  const key = `upgrade:projections:${projectId}`;
  const signature = requestHash([1, plan.signature, plan.source.projectDigest ?? null]);
  const previous = sqlite.query<{ value: string }, [string]>("SELECT value FROM meta WHERE key=?").get(key);
  const cursor = previous ? progress.parse(JSON.parse(previous.value)) : undefined;
  const checksum = (source: string, copied: number) => requestHash([key, source, copied]);
  if (cursor && cursor.checksum !== checksum(cursor.signature, cursor.copied))
    throw new Error("Invalid projection checkpoint checksum");
  const count = () =>
    sqlite.query<{ n: number }, [string]>("SELECT count(*) AS n FROM projections WHERE project_id=?").get(projectId)!.n;
  const remember = (copied: number) =>
    sqlite.run("INSERT OR REPLACE INTO meta(key,value) VALUES (?,?)", [
      key,
      JSON.stringify({ signature, copied, checksum: checksum(signature, copied) }),
    ]);
  if (cursor && cursor.signature !== signature)
    sqlite.transaction(() => {
      metadata.removeProject(projectId);
      remember(0);
    })();
  const prefix = cursor?.signature === signature ? cursor.copied : 0;
  if (count() !== prefix) throw new Error("Invalid projection checkpoint count");
  const artifacts = createArtifactProjectionImport(target, plan, store);
  let markers = 0;
  let copied = 0;
  for await (const row of plan.source.projections(projectId)) {
    const next =
      row.type === "artifact"
        ? await artifacts(row, copied >= prefix)
        : await prepare(plan, row, store, copied >= prefix);
    if (!next) {
      markers++;
      continue;
    }
    if (copied >= prefix)
      sqlite.transaction(() => {
        if (metadata.get(projectId, next.item_id)) throw new Error("Legacy projection address collision");
        metadata.put(next);
        remember(copied + 1);
      })();
    if (!isDeepStrictEqual(metadata.get(projectId, next.item_id), next))
      throw new Error("Projection verification failed");
    copied++;
  }
  if (copied < prefix || copied !== count()) throw new Error("Legacy projection count mismatch");
  return copied + markers;
};

export const verifyProjectionCount = (legacy: LegacyRecordSource, count: number) => {
  if (count !== (legacy.projectionDigest?.count ?? 0)) throw new Error("Unconverted legacy file projections");
};
