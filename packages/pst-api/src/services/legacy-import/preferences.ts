import { Database } from "bun:sqlite";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  type LegacyPreference,
  type LegacyPreferenceSource,
  type LegacyRecordSource,
  resumeSqliteSwitch,
  type SwitchPhase,
  stageSqliteCore,
} from "pst-db";
import {
  bindSqliteUpgradeDevice,
  createSqliteCoreServices,
  createSqlitePreferenceOwnerResolver,
  type HistorySourceOwner,
} from "pst-db/sqlite";
import { jsonSchema } from "pst-sync-contracts";
import { emptyRecord, flatten, recordBytes, type Store, storageLimits } from "pstdio-records";
import { logSqliteSwitchPhase, logStartupPhase } from "../../lib/startup-phase";
import { preferenceId, preferenceNamespace } from "../core-records/preferences-layout";
import { createPromotedFileStage } from "../record-storage/promoted-files";
import { assertOwner, recordId, requestHash } from "../records/identity";
import { verifyFileCredentials } from "./credentials";
import { type ConversionInput, prepareUpgradeBindings } from "./extension-upgrades";
import { type HistoryPlan, privatePlans, stagePrivateHistory } from "./private-history";
import { stageProjections, verifyProjectionCount } from "./projections";
import { type RecordInput, type RecordPlan, type RecordProgress, recordPlan, stageRecords } from "./record-stage";
import { openPreferenceStage, relayVerification, verifyStagingState } from "./relay-verification";
import { includeProjects, rememberGroups, spaceTasks } from "./space-manifest";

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

const stageDevice = async (
  target: Target,
  legacy: LegacyRecordSource,
  input: RecordInput | undefined,
  verifyRelay: boolean,
  publish: boolean,
) => {
  if (!input) return [];
  if (verifyRelay) await legacy.checkRelayCoverage();
  if (publish) await verifyFileCredentials(target.sqlite, input.home);
  const plans = await privatePlans(legacy, input.deviceId, target.db, input.storageRoot ?? join(input.home, "storage"));
  bindSqliteUpgradeDevice(target.db, input.deviceId);
  return plans;
};

const stageSpaces = async (
  input: Input,
  progress?: Progress,
  recordInput?: ConversionInput,
  onRecord?: RecordProgress,
  verifyRelay = false,
  publish?: (phase: SwitchPhase) => void,
) => {
  const resolveUpgrades = await prepareUpgradeBindings(recordInput);
  const preferences = { team: 0, personal: 0 };
  const privateHistory = { items: 0, pending: 0 };
  const records = { live: 0, tombstones: 0, pending: 0 };
  let preferenceWrites = 0;
  const verification = verifyRelay && recordInput ? relayVerification(recordInput, !!publish) : undefined;
  const result = await stageSqliteCore(
    input,
    undefined,
    async (target, source, legacy) => {
      const histories = await stageDevice(target, legacy, recordInput, !!verification, !!publish);
      const promoted = recordInput && createPromotedFileStage(target.db, legacy.owners);
      const groups = await source.groups();
      const { boards, skillCounts } = await includeProjects(groups, legacy, target, !!recordInput);
      const manifest = rememberGroups(target, groups, histories, input.privateOwner);
      const tasks = spaceTasks(manifest, histories);
      let projections = 0;
      // SQLite total_changes() includes temporary rows. Keep disposable link and
      // number indexes off the writer so verification counts only durable changes.
      using lookup = recordInput ? new Database(target.path, { readonly: true, strict: true }) : null;
      const resolved = resolveUpgrades(lookup);
      for (const { group, file } of tasks) {
        const plan =
          resolved && promoted && lookup && group.sync === "team"
            ? await recordPlan(
                { home: target.home, sqlite: lookup },
                legacy,
                resolved,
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
    (target) => {
      verification?.finish(target);
      if (publish) {
        if (!verification) throw new Error("Missing SQLite conversion verification");
        target.db.transaction(
          (tx) => {
            const { meta } = createSqliteCoreServices(tx);
            meta.set("upgrade.convertedAt", Date.now());
            meta.set("converted", true);
          },
          { behavior: "immediate" },
        );
      }
    },
    publish,
  );
  return { ...result, preferences, preferencePagesWritten: preferenceWrites, records, privateHistory };
};
export const stageSqlitePreferences = (input: Input, progress?: Progress) => stageSpaces(input, progress);
export const stageSqliteRecords = (input: Input & ConversionInput, progress?: RecordProgress) =>
  stageSpaces(input, undefined, input, progress);

/** Offline qualification only. No engine marker or connection to a relay is created. */
export const prepareSqliteRelayCutover = (input: Input & ConversionInput, progress?: RecordProgress) =>
  stageSpaces(input, undefined, input, progress, true);

// Internal upgrade coordinator. Only a full verified import can commit a switch.
// The SQLite host can resume a committed switch but cannot start an import.
export const convertSqliteHome = async (
  input: Input & ConversionInput,
  progress: (phase: SwitchPhase) => void = () => {},
) => {
  if (input.storageRoot && input.storageRoot !== join(input.home, "storage"))
    throw new Error("SQLite conversion requires the original storage directory");
  const report = (phase: SwitchPhase) => {
    logSqliteSwitchPhase(phase);
    progress(phase);
  };
  if (await resumeSqliteSwitch(input, report)) return;
  logStartupPhase("database_sqlite_backup");
  await stageSpaces(input, undefined, input, undefined, true, report);
};
