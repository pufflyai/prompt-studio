import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { resourceActivityOwnerId } from "pst-api-contracts";
import { canonicalExtensionId, extensionTransportName } from "pst-api-contracts/extension-host";
import type { RecordKindDeclarations } from "pst-api-contracts/extension-kernel";
import type { LegacyRecordRow, LegacyRecordSource, stageSqliteCore } from "pst-db";
import { resolvePstStatePath } from "pst-paths";
import type { SyncSpace } from "pst-sync/encryption";
import { serviceAddress } from "pst-sync/relay";
import { publishedExtensionsId } from "pst-sync-contracts";
import { pendingIndex, type Save, type Store } from "pstdio-records";
import { deviceAutomationsOwnerId } from "../core-records/automations";
import type { createPromotedFileStage } from "../record-storage/promoted-files";
import { operationId, recordId, requestHash } from "../records/identity";
import { recordKindDeclarations } from "../records/kind-declarations";
import { createLegacyBridge } from "../relay/legacy-bridge";
import { verifyActivity } from "./activity";
import { coreAssetOwner, legacyAssetVerifier, stageTransfers } from "./assets";
import { type Boards, boardPlan } from "./boards";
import { stageDeviceLinks } from "./device-links";
import { documentPlan } from "./documents";
import { stageLinks } from "./links";
import { localKinds, stageLocalItems } from "./local-items";
import { metadataRecords, stageMetadata } from "./metadata";
import { numberPages, numberTargets } from "./numbers";
import { pendingAllocation, verifyPendingFloors } from "./pending-numbers";
import { verifyPublications } from "./publications";
import { importRecord, pendingOperation, type RecordOwner } from "./record-values";

type Project = Parameters<typeof createLegacyBridge>[0] & { space: SyncSpace; personal?: SyncSpace };
type Target = Parameters<NonNullable<Parameters<typeof stageSqliteCore>[2]>>[0];
export type RecordInput = {
  home: string;
  storageRoot?: string;
  deviceId: string;
  projects: Project[];
  declarations?: readonly { projectId: string; extensionId: string; kinds: RecordKindDeclarations }[];
};
export type RecordProgress = (page: { projectId: string; copied: number }) => void;

const cursors = async (input: RecordInput, projectId: string, owners: RecordOwner[], sharedDocuments: string[]) => {
  if (!owners.some((owner) => owner.joined)) return;
  const matches = input.projects.filter((p) => p.workbenchId === projectId);
  const project = matches[0];
  if (matches.length !== 1 || !project || project.space.projectId !== projectId || project.space.spaceOwner !== null)
    throw new Error("Missing verified legacy project space");
  const bridge = createLegacyBridge(project, resolvePstStatePath({ env: { PSTDIO_HOME: input.home } }));
  const streams = [];
  for (const owner of owners) {
    if (!owner.joined) continue;
    const documentId = await project.space.documentId(extensionTransportName(owner.extensionId, "record-stream-v2"));
    const receipt = await bridge.head(null, documentId);
    // A receipt corroborates the cloned database. It cannot advance a stale backup.
    if (receipt !== undefined && receipt !== owner.after) throw new Error("Legacy receipt and owner cursor disagree");
    streams.push({ documentId, after: owner.after, skipped: owner.skipped, ...(receipt !== undefined && { receipt }) });
  }
  // The legacy Yjs reader keeps its cursor in memory. Only the bridge writes
  // a durable head, after merging the frozen document into local storage.
  for (const name of sharedDocuments) {
    const documentId = await project.space.documentId(name);
    const receipt = await bridge.head(null, documentId);
    if (receipt !== undefined) streams.push({ documentId, after: receipt, receipt, skipped: false });
  }
  return { projectId, origin: serviceAddress(project.relayOrigin), spaceOwner: null, owners: streams };
};

const verifyOwners = (owners: RecordOwner[]) => {
  // Legacy SQL guarantees unique (owner_id, record_id) pairs. Checking that
  // stable names remain distinct avoids retaining every ID during the copy.
  if (new Set(owners.map((o) => canonicalExtensionId(o.extensionId))).size !== owners.length)
    throw new Error("Colliding legacy record owner");
  for (const owner of owners) {
    if (
      owner.extensionId === deviceAutomationsOwnerId &&
      (owner.assets || owner.assetTransfers || owner.textFields || owner.nativeFields || owner.links || owner.installed)
    )
      throw new Error("Unresolved legacy device assignment owner");
    if (coreAssetOwner(owner.extensionId) && (owner.textFields || owner.nativeFields || owner.links || owner.installed))
      throw new Error("Unresolved legacy core record owner");
    if (
      owner.extensionId === "pstdio" &&
      (!owner.pending || owner.joined) &&
      !owner.assetTransfers &&
      !owner.textFields &&
      !owner.nativeFields &&
      !owner.assets
    )
      continue;
    if (["pstdio", "core", "pstdio.personal-history", "pstdio.automation-runs"].includes(owner.extensionId))
      throw new Error("Legacy owner requires dedicated core conversion");
  }
};

export const recordPlan = async (
  target: Pick<Target, "home" | "sqlite">,
  source: LegacyRecordSource,
  input: RecordInput,
  projectId: string,
  groups: Boards,
  skillCount: number,
  promoted: ReturnType<typeof createPromotedFileStage>,
) => {
  if (!input.deviceId) throw new Error("Missing import device ID");
  const installed = new Set(
    target.sqlite
      .query<{ extension_id: string }, []>("SELECT extension_id FROM extensions")
      .all()
      .map((row) => canonicalExtensionId(row.extension_id)),
  );
  const declarations = new Map<string, RecordKindDeclarations>();
  for (const entry of input.declarations ?? []) {
    if (entry.projectId !== projectId) continue;
    const owner = canonicalExtensionId(entry.extensionId);
    if (!installed.has(owner) || declarations.has(owner)) throw new Error("Unverified legacy kind declaration owner");
    declarations.set(owner, structuredClone(entry.kinds));
  }
  const owners = source.owners
    .filter((o) => o.projectId === projectId)
    .map((o) => {
      const ext = canonicalExtensionId(o.extensionId);
      const kinds = declarations.get(ext) ?? {};
      // Preserve declaration order in the checkpoint hash. The first matching prefix wins.
      const mappings = Object.entries(kinds).flatMap(([kind, { upgrade }]) => (upgrade ? [{ kind, upgrade }] : []));
      return { ...o, installed: installed.has(ext), mappings, schema: recordKindDeclarations(ext, kinds) };
    });
  verifyOwners(owners);
  const { metadata, references, sharedDocuments } = await metadataRecords(source, projectId);
  const relay = await cursors(input, projectId, owners, sharedDocuments);
  const storageRoot = input.storageRoot ?? join(input.home, "storage");
  const boards = boardPlan(
    groups.filter((g) => g.projectId === projectId),
    declarations,
  );
  const documents = await documentPlan(source, projectId, owners);
  const signature = requestHash([
    19,
    references?.digest ?? null,
    source.projectionDigest ?? null,
    documents,
    skillCount,
    skillCount ? source.skillDigest : null,
    source.numberDigest ?? null,
    boards,
    boards.length ? (source.boardDigest ?? null) : null,
    storageRoot,
    input.deviceId,
    owners,
    relay ?? null,
    input.projects
      .filter((project) => project.workbenchId === projectId)
      .map((project) => [project.managerOrigin, project.accountId]),
    metadata,
  ]);
  const hasLinks = owners.some((o) => o.links);
  const targets =
    hasLinks || owners.some((o) => o.extensionId === "pstdio" && (o.live || o.tombstones))
      ? numberTargets(target.sqlite)
      : undefined;
  const links =
    hasLinks && targets
      ? await stageLinks(
          target.sqlite,
          source,
          projectId,
          new Map(owners.map((o) => [o.id, o])),
          targets,
          input.deviceId,
        )
      : undefined;
  stageDeviceLinks(target.home, projectId, signature, links?.deviceLinks);
  return {
    artifactBindings: new Map<string, { generation: string; file: string }>(),
    promoteFile: promoted.plan(storageRoot, projectId),
    documents,
    links,
    targets,
    skillCount,
    source,
    projectId,
    storageRoot,
    device: input.deviceId,
    boards,
    owners,
    relay,
    signature,
    references,
    metadata,
  };
};
export type RecordPlan = Awaited<ReturnType<typeof recordPlan>>;

const operations = async (plan: RecordPlan, owners: Map<number, RecordOwner>) => {
  const saves: Save[] = [];
  const ids = new Set<string>();
  const receipts = new Map<string, string>();
  for await (const { ownerId, operation } of plan.source.operations(plan.projectId)) {
    if (ids.has(operation.operationId)) throw new Error("Duplicate operation ID across legacy owners");
    ids.add(operation.operationId);
    const owner = owners.get(ownerId)!;
    const save = pendingOperation(owner, operation, plan.device);
    if (owner.extensionId === "pstdio") pendingAllocation(operation, save);
    // Keep the original save ID on the relay. Only the originating device and
    // canonical extension may look up that unscoped ID through the SDK.
    if (plan.relay && owner.extensionId !== "pstdio" && !coreAssetOwner(owner.extensionId))
      receipts.set(save.id, operationId(plan.device, canonicalExtensionId(owner.extensionId), save.id));
    saves.push(save);
  }
  if (saves.length !== plan.owners.reduce((n, owner) => n + owner.pending, 0))
    throw new Error("Legacy operation count mismatch");
  return { saves, receipts };
};

const importedReceipt = (scoped: string) => ({
  status: "authored",
  detail: { admission: { fingerprint: `legacy:${scoped}` } },
});
export const stagePending = (store: Store, saves: Save[], receipts?: Map<string, string>) => {
  const stored = store.pending();
  if (stored.length > saves.length) throw new Error("Unexpected staged saves");
  for (const [index, entry] of stored.entries())
    if (entry.batch !== null || !isDeepStrictEqual(entry.save, saves[index]))
      throw new Error("Staged pending verification failed");
  for (let offset = stored.length; offset < saves.length; offset += 32) {
    const pendingAdd = saves.slice(offset, offset + 32);
    const outcomes = pendingAdd.flatMap(({ id }) => {
      const scoped = receipts?.get(id);
      return scoped ? [{ save: id, ...importedReceipt(scoped) }] : [];
    });
    store.commit({
      pendingAdd,
      outcomes,
      meta: { legacy: { ...store.meta().legacy, pending: offset + pendingAdd.length } },
    });
  }
  for (const [id, scoped] of receipts ?? []) {
    if (!isDeepStrictEqual(store.outcome(id), importedReceipt(scoped)))
      throw new Error("Invalid imported operation receipt");
  }
  if (
    stored.length !== saves.length &&
    !isDeepStrictEqual(
      store.pending(),
      saves.map((save) => ({ save, batch: null })),
    )
  )
    throw new Error("Staged pending verification failed");
};

const verifyRelayCursor = (store: Store, plan: RecordPlan) => {
  const legacy = store.meta().legacy;
  if (!legacy) throw new Error("Missing staged record identity");
  if (legacy.rows === undefined) {
    store.commit({ meta: { legacy: { ...legacy, ...plan.relay, rows: 0 } } });
    return 0;
  }
  const { projectId, origin, spaceOwner, owners } = legacy;
  const actual = owners === undefined ? undefined : { projectId, origin, spaceOwner, owners };
  if (!isDeepStrictEqual(actual, plan.relay)) throw new Error("Staged relay cursor verification failed");
  return Number(legacy.rows);
};

const matchesInventory = (plan: RecordPlan, live: number, tombstones: number) =>
  live === plan.owners.reduce((n, o) => n + o.live, 0) &&
  tombstones === plan.owners.reduce((n, o) => n + o.tombstones, 0);

const verifyPage = (store: Store, puts: Awaited<ReturnType<typeof importRecord>>[]) => {
  for (const { optimisticTexts: _, ...record } of puts) {
    const read = store.get(record.id);
    if (!isDeepStrictEqual(record, read) || JSON.stringify(record.val) !== JSON.stringify(read?.val))
      throw new Error("Staged record verification failed");
  }
};

const rememberArtifactBinding = (plan: RecordPlan, owner: RecordOwner, row: LegacyRecordRow) => {
  if (row.native?.artifact) {
    const { key, generation } = row.native.artifact;
    const id = recordId(canonicalExtensionId(owner.extensionId), `document:${key}`);
    if (plan.artifactBindings.has(id)) throw new Error("Multiple live files refer to one legacy artifact editor");
    plan.artifactBindings.set(id, { generation, file: row.recordId });
  }
};
async function* convertedPages(
  store: Store,
  plan: RecordPlan,
  owners: Map<number, RecordOwner>,
  queue: ReturnType<typeof pendingIndex>,
  saves: Save[],
) {
  const reserved = new Set(localKinds(plan));
  let fields = 0;
  const verifyAssets = legacyAssetVerifier(plan.storageRoot, plan.projectId);
  for await (const page of plan.source.pages(plan.projectId, "extensions")) {
    const puts = [];
    for (const row of page) {
      const owner = owners.get(row.ownerId)!;
      fields += row.native?.fields.length ?? 0;
      rememberArtifactBinding(plan, owner, row);
      await verifyAssets(owner.extensionId, row);
      const record = await importRecord(owner, row, queue, !!plan.relay, saves, plan.device, store, plan.links);
      if (!record.vdeleted && row.recordId.startsWith('["blob-file",'))
        await plan.promoteFile(canonicalExtensionId(owner.extensionId), row.recordId, record.val);
      if (reserved.has(record.kind)) throw new Error("Legacy record uses a reserved local kind");
      if (!plan.links) plan.targets?.index(owner, record);
      puts.push({ record, deleted: row.deleted });
    }
    yield puts;
  }
  if (fields !== (await plan.source.fieldCount(plan.projectId)))
    throw new Error("Unresolved legacy native field markers");
  if (plan.targets) yield* numberPages(plan.source, plan.projectId, plan.targets, queue);
  if (!plan.owners.some((o) => o.extensionId === resourceActivityOwnerId)) return;
  for await (const page of plan.source.pages(plan.projectId, "activity")) {
    const puts = [];
    for (const row of page) {
      const owner = owners.get(row.ownerId)!;
      await verifyAssets(owner.extensionId, row);
      const record = await importRecord(owner, row, queue, !!plan.relay, saves, plan.device, store);
      puts.push({ record, deleted: row.deleted });
    }
    yield puts;
  }
}

export const stageRecords = async (store: Store, plan: RecordPlan, progress?: RecordProgress) => {
  const { projectId, relay } = plan;
  const owners = new Map(plan.owners.map((owner) => [owner.id, owner]));
  for (const owner of owners.values()) store.registerKinds(owner.schema);
  const { saves, receipts } = await operations(plan, owners);
  const queue = pendingIndex(saves);
  verifyPendingFloors(plan.metadata, queue);
  const prefix = verifyRelayCursor(store, plan);
  await stageMetadata(store, plan.metadata, plan.references);
  await stageTransfers(store, plan);
  let live = 0;
  let tombstones = 0;
  for await (const page of convertedPages(store, plan, owners, queue, saves)) {
    const copying = live + tombstones >= prefix;
    const puts = page.map(({ record, deleted }) => {
      if (deleted) tombstones++;
      else live++;
      return record;
    });
    const copied = live + tombstones;
    if (!copying && copied > prefix) throw new Error("Incomplete staged records page");
    if (
      copying &&
      (new Set(puts.map((item) => item.id)).size !== puts.length ||
        puts.some((item) => item.kind === "core/published-extension" && store.get(item.id)))
    )
      throw new Error("Conflicting staged record identities");
    if (copying) store.commit({ puts, meta: { legacy: { ...store.meta().legacy, ...relay, rows: copied } } });
    verifyPage(store, puts);
    if (copying) progress?.({ projectId, copied });
  }
  if (queue.size || live + tombstones < prefix || !matchesInventory(plan, live, tombstones))
    throw new Error("Staged record count mismatch");
  if (plan.owners.some((owner) => owner.extensionId === publishedExtensionsId)) verifyPublications(store);
  if (plan.owners.some((o) => o.extensionId === resourceActivityOwnerId)) verifyActivity(store);
  plan.links?.verify(store);
  await stageLocalItems(store, plan);
  if (new Set(saves.map((s) => s.id)).size !== saves.length) throw new Error("Conflicting legacy room save");
  const pending = relay ? saves : [];
  stagePending(store, pending, receipts);
  return { live, tombstones, pending: pending.length };
};
