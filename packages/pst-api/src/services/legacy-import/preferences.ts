import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { type LegacyPreference, type LegacyPreferenceSource, type LegacyRecordSource, stageSqliteCore } from "pst-db";
import { bindSqliteUpgradeDevice, createSqlitePreferenceOwnerResolver, type HistorySourceOwner } from "pst-db/sqlite";
import { jsonSchema } from "pst-sync-contracts";
import { emptyRecord, flatten, recordBytes, type Store, storageLimits } from "pstdio-records";
import { z } from "zod";
import { historyOwnerKey } from "../core-records/history/identity";
import { preferenceId, preferenceNamespace } from "../core-records/preferences-layout";
import { createPromotedFileStage } from "../record-storage/promoted-files";
import { assertOwner, recordId, requestHash } from "../records/identity";
import { privateFile } from "../records/space-file";
import { type HistoryPlan, privatePlans, stagePrivateHistory } from "./private-history";
import { stageProjections, verifyProjectionCount } from "./projections";
import { type RecordInput, type RecordPlan, type RecordProgress, recordPlan, stageRecords } from "./record-stage";
import { openPreferenceStage, relayVerification, verifyStagingState } from "./relay-verification";

type Input = Parameters<typeof stageSqliteCore>[0] & { privateOwner?: HistorySourceOwner };
type Group = Awaited<ReturnType<LegacyPreferenceSource["groups"]>>[number];
type Progress = (page: Pick<Group, "projectId" | "sync"> & { copied: number }) => void;
type Target = Parameters<NonNullable<Parameters<typeof stageSqliteCore>[2]>>[0];
type Resolver = ReturnType<typeof createSqlitePreferenceOwnerResolver>;

const preferenceRecord = async (group: Group, row: LegacyPreference, resolve: Resolver) => {
  const owner = await resolve({ ...row, project_id: group.projectId });
  if (!owner || owner.projectId !== group.projectId) throw new Error("Unresolved legacy preference owner");
  assertOwner(owner.extensionId);
  const key = { ...owner, key: row.key };
  const record = emptyRecord(recordId("core", preferenceId(key)), "core/preference");
  const value = JSON.parse(row.value ?? "null", (_key, value) => {
    if (typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value))
      throw new Error("Unsafe legacy preference number");
    return value;
  });
  record.val = {
    ...key,
    projectId: group.projectId,
    namespace: preferenceNamespace(key),
    present: true,
    value: jsonSchema.parse(value),
    sync: group.sync,
    updatedAt: row.updated_at,
  };
  if (recordBytes(record.val) > storageLimits.recordBytes) throw new Error("Oversized structured legacy preference");
  for (const path of Object.keys(flatten(record.val))) record.stamps[path] = [0, "legacy"];
  return record;
};

const verifyPrefix = (
  store: Store,
  identity: string,
  signature: string,
  plan?: RecordPlan | HistoryPlan,
  verifyRelay = false,
) => {
  const { legacy, joined, saveN, appliedSeq } = store.meta();
  const copied = legacy?.copied ?? 0;
  const rows = legacy?.rows ?? 0;
  const pending = legacy?.pending ?? 0;
  const metadata = legacy?.metadata ?? legacy?.versions ?? 0;
  const localItems = legacy?.localItems ?? legacy?.views ?? 0;
  const transfers = store.stagedAssetKeys();
  if (transfers.length !== (legacy?.transfers ?? 0)) throw new Error("Invalid staged transfer checkpoint");
  if (!plan && (localItems || rows || pending || metadata || transfers.length || (legacy?.owners && !legacy.state)))
    throw new Error("Cannot replace staged records with a preference-only import");
  verifyStagingState(legacy, signature, verifyRelay);
  if (
    typeof copied !== "number" ||
    !Number.isSafeInteger(copied) ||
    copied < 0 ||
    (legacy &&
      (legacy.unit !== "preferences" || legacy.identity !== identity || typeof legacy.signature !== "string")) ||
    joined ||
    saveN ||
    appliedSeq ||
    typeof rows !== "number" ||
    !Number.isSafeInteger(rows) ||
    rows < 0 ||
    store.pending().length !== pending ||
    store.count("core/migration") +
      store.count("core/project") +
      store.count("core/resource-prefix") +
      store.count("core/history-reference") !==
      metadata ||
    typeof localItems !== "number" ||
    !Number.isSafeInteger(localItems) ||
    localItems < 0 ||
    store.storedCount() !== copied + rows + Number(metadata) + localItems ||
    store.count("core/preference") !== copied
  )
    throw new Error("Invalid staged preference checkpoint");
  // Only reset a file that belongs entirely to this offline import unit.
  if (legacy && legacy.signature !== signature) {
    store.reset({
      stagedRemove: transfers,
      pendingReplace: [],
      meta: { legacy: { unit: "preferences", localOnlyKinds: ["core/preference"], identity, signature, copied: 0 } },
    });
    return 0;
  }
  return copied;
};

const verifyPreferencePage = (store: Store, puts: Awaited<ReturnType<typeof preferenceRecord>>[]) => {
  for (const record of puts)
    if (!isDeepStrictEqual(store.get(record.id), record)) throw new Error("SQLite preference verification failed");
};

const copyPreferences = async ({
  store,
  group,
  source,
  resolve,
  prefix,
  identity,
  signature,
  progress,
}: {
  store: Store;
  group: Group;
  source: LegacyPreferenceSource;
  resolve: Resolver;
  prefix: number;
  identity: string;
  signature: string;
  progress?: Progress;
}) => {
  let offset = 0;
  for await (const page of group.count ? source.pages(group) : []) {
    const puts = await Promise.all(page.map((row) => preferenceRecord(group, row, resolve)));
    const copied = offset + puts.length;
    const copying = offset >= prefix;
    if (!copying && copied > prefix) throw new Error("Incomplete legacy preference page");
    if (copying) {
      const ids = new Set(puts.map((item) => item.id));
      if (ids.size !== puts.length || puts.some((item) => store.get(item.id)))
        throw new Error("Legacy preferences collide at the same canonical address");
      store.commit({
        puts,
        meta: { legacy: { unit: "preferences", localOnlyKinds: ["core/preference"], identity, signature, copied } },
      });
    }
    verifyPreferencePage(store, puts);
    offset = copied;
    if (copying) progress?.({ projectId: group.projectId, sync: group.sync, copied });
  }
  if (offset !== group.count || store.count("core/preference") !== offset)
    throw new Error("SQLite preference count mismatch");
  return offset;
};

const stageGroup = async (
  target: Target,
  source: LegacyPreferenceSource,
  group: Group,
  file: string,
  progress?: Progress,
  plan?: RecordPlan,
  onRecord?: RecordProgress,
  verifyRelay = false,
  history?: HistoryPlan,
) => {
  const identity = requestHash([group.projectId, group.sync, file]);
  const store = openPreferenceStage(target.home, group.projectId, file);
  try {
    const resolve = createSqlitePreferenceOwnerResolver(target.db);
    const unit = history ?? plan;
    const signature = unit ? requestHash([source.signature, unit.signature]) : source.signature;
    const prefix = verifyPrefix(store, identity, signature, unit, verifyRelay);
    const offset = await copyPreferences({ store, group, source, resolve, prefix, identity, signature, progress });
    if (unit && !store.meta().legacy)
      store.commit({
        meta: {
          legacy: { unit: "preferences", identity, signature, localOnlyKinds: ["core/preference"], copied: offset },
        },
      });
    const records = plan ? await stageRecords(store, plan, onRecord) : undefined;
    const projections = plan ? await stageProjections(target, plan, store) : 0;
    const privateRows = history ? await stagePrivateHistory(store, history) : undefined;
    store.checkpoint();
    return { offset, records, privateRows, projections, legacy: store.meta().legacy };
  } finally {
    store.close();
  }
};

const manifestSchema = z
  .object({
    privateFile: z
      .string()
      .regex(/^private-[a-f0-9]{64}\.db$/)
      .optional(),
    histories: z
      .array(z.object({ projectId: z.string().min(1), file: z.string().regex(/^private-[a-f0-9]{64}\.db$/) }))
      .optional(),
    groups: z.array(z.object({ projectId: z.string().min(1), sync: z.enum(["team", "personal"]) })),
  })
  .strict();

const readManifest = (home: string, value?: string) => {
  if (value === undefined) {
    if (existsSync(join(home, "records"))) throw new Error("Missing preference space manifest");
    return manifestSchema.parse({ groups: [] });
  }
  const saved = JSON.parse(value);
  const manifest = manifestSchema.parse(saved.manifest);
  if (
    requestHash(manifest) !== saved.checksum ||
    (!manifest.privateFile && manifest.groups.some((group) => group.sync === "personal"))
  )
    throw new Error("Invalid preference space manifest");
  return manifest;
};

// Bind the legacy device's private rows once. Retrying under a different login must never
// copy them into a second account. A complete manifest includes interrupted and now-empty groups.
const rememberGroups = (target: Target, groups: Group[], histories: HistoryPlan[], owner?: HistorySourceOwner) => {
  const key = "upgrade.preference-spaces";
  const previous = target.sqlite.query<{ value: string }, [string]>("SELECT value FROM meta WHERE key=?").get(key);
  const state = readManifest(target.home, previous?.value);
  if (state.privateFile || groups.some((group) => group.sync === "personal")) {
    if (!owner) throw new Error("A verified private owner is required to stage personal preferences");
    const file = privateFile(historyOwnerKey(owner));
    if (state.privateFile && state.privateFile !== file) throw new Error("Private preference owner changed");
    state.privateFile = file;
  }
  if (
    state.histories?.some((prior) => !histories.some((h) => prior.projectId === h.projectId && prior.file === h.file))
  )
    throw new Error("Missing previously staged private history");
  if (histories.length) state.histories = histories.map(({ projectId, file }) => ({ projectId, file }));
  const spaces = new Map(groups.map((group) => [JSON.stringify([group.projectId, group.sync]), group]));
  for (const { projectId, sync } of state.groups) {
    const id = JSON.stringify([projectId, sync]);
    if (!spaces.has(id)) spaces.set(id, { projectId, sync, count: 0 });
  }
  state.groups = [...spaces.values()].map(({ projectId, sync }) => ({ projectId, sync }));
  const manifest = manifestSchema.parse(state);
  const value = JSON.stringify({ manifest, checksum: requestHash(manifest) });
  if (value !== previous?.value) target.sqlite.run("INSERT OR REPLACE INTO meta(key,value) VALUES (?,?)", [key, value]);
  return { spaces, privateFile: state.privateFile };
};

const includeProjects = async (groups: Group[], legacy: LegacyRecordSource, target: Target, enabled: boolean) => {
  const skillCounts = new Map<string, number>();
  if (!enabled) return { boards: [], skillCounts };
  const boards = await legacy.boards();
  const skills = await legacy.skillGroups();
  for (const row of skills) skillCounts.set(row.projectId, row.count);
  const team = new Set(groups.filter((g) => g.sync === "team").map((g) => g.projectId));
  for (const { projectId } of [...legacy.owners, ...boards, ...skills, ...(await legacy.numberProjects())]) {
    if (!team.has(projectId)) groups.push({ projectId, sync: "team", count: 0 });
    team.add(projectId);
  }
  // An empty project still needs its own space after the source registry is retired.
  const active = target.sqlite.query<{ id: string }, []>(
    "SELECT id FROM projects WHERE deleted_at IS NULL ORDER BY id",
  );
  for (const { id } of active.iterate()) {
    if (!team.has(id)) groups.push({ projectId: id, sync: "team", count: 0 });
  }
  return { boards, skillCounts };
};

const spaceTasks = (manifest: ReturnType<typeof rememberGroups>, histories: HistoryPlan[]) => {
  const tasks = [...manifest.spaces.values()].map((group) => ({
    group,
    file: group.sync === "team" ? "project.db" : manifest.privateFile!,
  }));
  for (const { projectId, file } of histories)
    if (!tasks.some((t) => t.group.projectId === projectId && t.file === file))
      tasks.push({ group: { projectId, sync: "personal", count: 0 }, file });
  return tasks;
};

const stageDevice = async (target: Target, legacy: LegacyRecordSource, input?: RecordInput) => {
  if (!input) return [];
  const plans = await privatePlans(legacy, input.deviceId, target.db, input.storageRoot ?? join(input.home, "storage"));
  bindSqliteUpgradeDevice(target.db, input.deviceId);
  return plans;
};

const stageSpaces = async (
  input: Input,
  progress?: Progress,
  recordInput?: RecordInput,
  onRecord?: RecordProgress,
  verifyRelay = false,
) => {
  const preferences = { team: 0, personal: 0 };
  const privateHistory = { items: 0, pending: 0 };
  const records = { live: 0, tombstones: 0, pending: 0 };
  let preferenceWrites = 0;
  const verification = verifyRelay && recordInput ? relayVerification(recordInput) : undefined;
  const result = await stageSqliteCore(
    input,
    undefined,
    async (target, source, legacy) => {
      if (verification) await legacy.checkRelayCoverage();
      const promoted = recordInput && createPromotedFileStage(target.db, legacy.owners);
      const groups = await source.groups();
      const { boards, skillCounts } = await includeProjects(groups, legacy, target, !!recordInput);
      const histories = await stageDevice(target, legacy, recordInput);
      const manifest = rememberGroups(target, groups, histories, input.privateOwner);
      const tasks = spaceTasks(manifest, histories);
      let projections = 0;
      // SQLite total_changes() includes temporary rows. Keep disposable link and
      // number indexes off the writer so verification counts only durable changes.
      using lookup = recordInput ? new Database(target.path, { readonly: true, strict: true }) : null;
      for (const { group, file } of tasks) {
        const plan =
          recordInput && promoted && lookup && group.sync === "team"
            ? await recordPlan(
                { home: target.home, sqlite: lookup },
                legacy,
                recordInput,
                group.projectId,
                boards,
                skillCounts.get(group.projectId) ?? 0,
                promoted,
              )
            : undefined;
        const history = histories.find((h) => h.projectId === group.projectId && h.file === file);
        const staged = await stageGroup(
          target,
          source,
          group,
          file,
          (page) => {
            preferenceWrites++;
            progress?.(page);
          },
          plan,
          onRecord,
          verifyRelay,
          history,
        );
        if (staged.privateRows) {
          privateHistory.items += staged.privateRows.items;
          privateHistory.pending += staged.privateRows.pending;
        }
        projections += staged.projections;
        await verification?.accept(group, file, plan, staged.legacy, history, staged.privateRows);
        preferences[group.sync] += staged.offset;
        if (staged.records) {
          records.live += staged.records.live;
          records.tombstones += staged.records.tombstones;
          records.pending += staged.records.pending;
        }
      }
      if (promoted) {
        verifyProjectionCount(legacy, projections);
        promoted.seal();
      }
    },
    verification?.finish,
  );
  return { ...result, preferences, preferencePagesWritten: preferenceWrites, records, privateHistory };
};
export const stageSqlitePreferences = (input: Input, progress?: Progress) => stageSpaces(input, progress);
export const stageSqliteRecords = (input: Input & RecordInput, progress?: RecordProgress) =>
  stageSpaces(input, undefined, input, progress);

/** Offline qualification only. No engine marker or connection to a relay is created. */
export const prepareSqliteRelayCutover = (input: Input & RecordInput, progress?: RecordProgress) =>
  stageSpaces(input, undefined, input, progress, true);
