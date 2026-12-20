import { existsSync, lstatSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  type LegacyPreference,
  type LegacyPreferenceSource,
  type LegacyRecordSource,
  stageSqliteCore,
} from "pstdio-db";
import { createSqlitePreferenceOwnerResolver, type HistorySourceOwner } from "pstdio-db/sqlite";
import { emptyRecord, flatten, openStore, recordBytes, type Store, storageLimits } from "pstdio-records";
import { jsonSchema } from "pstdio-sync-contracts";
import { z } from "zod";
import { historyOwnerKey } from "../core-records/history/identity";
import { coreKinds } from "../core-records/kinds";
import { preferenceId, preferenceNamespace } from "../core-records/preferences-layout";
import { assertOwner, recordId, requestHash } from "../records/identity";
import { recordKindDeclarations } from "../records/kind-declarations";
import { privateFile, segment } from "../records/space-file";

import type { Boards } from "./boards";
import { type RecordInput, type RecordPlan, type RecordProgress, recordPlan, stageRecords } from "./record-stage";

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

const openPreferenceStage = (home: string, projectId: string, file: string) => {
  const root = join(home, "records");
  const project = join(root, segment(projectId));
  for (const folder of [root, project]) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (!lstatSync(folder).isDirectory()) throw new Error("Invalid preference staging path");
  }
  for (const name of readdirSync(project)) {
    const entry = lstatSync(join(project, name));
    if (entry.isDirectory() && name === "project.db.documents") continue;
    if (!entry.isFile() || entry.nlink !== 1) throw new Error("Unexpected entry in preference staging directory");
  }
  return openStore({
    path: join(project, file),
    schema: recordKindDeclarations("core", coreKinds),
    groupCommit: false,
  });
};

const verifyPrefix = (store: Store, identity: string, signature: string, plan?: RecordPlan) => {
  const { legacy, joined, saveN, appliedSeq } = store.meta();
  const copied = legacy?.copied ?? 0;
  const rows = legacy?.rows ?? 0;
  const pending = legacy?.pending ?? 0;
  const metadata = legacy?.metadata ?? legacy?.versions ?? 0;
  const views = legacy?.views ?? 0;
  const transfers = store.stagedAssetKeys();
  if (transfers.length !== (legacy?.transfers ?? 0)) throw new Error("Invalid staged transfer checkpoint");
  if (!plan && (views || rows || pending || metadata || transfers.length || legacy?.owners))
    throw new Error("Cannot replace staged records with a preference-only import");
  if (legacy?.state) throw new Error("Cannot restage a converted space");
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
    store.count("core/migration") + store.count("core/project") + store.count("core/resource-prefix") !== metadata ||
    typeof views !== "number" ||
    !Number.isSafeInteger(views) ||
    views < 0 ||
    store.storedCount() !== copied + rows + Number(metadata) + views ||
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

const stageGroup = async (
  target: Target,
  source: LegacyPreferenceSource,
  group: Group,
  file: string,
  progress?: Progress,
  plan?: RecordPlan,
  onRecord?: RecordProgress,
) => {
  const identity = requestHash([group.projectId, group.sync, file]);
  const store = openPreferenceStage(target.home, group.projectId, file);
  try {
    const resolve = createSqlitePreferenceOwnerResolver(target.db);
    const signature = plan ? requestHash([source.signature, plan.signature]) : source.signature;
    const prefix = verifyPrefix(store, identity, signature, plan);
    let offset = 0;
    for await (const page of source.pages(group)) {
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
    if (plan && !store.meta().legacy)
      store.commit({
        meta: {
          legacy: { unit: "preferences", identity, signature, localOnlyKinds: ["core/preference"], copied: offset },
        },
      });
    const records = plan ? await stageRecords(store, plan, onRecord) : undefined;
    store.checkpoint();
    return { offset, records };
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
const rememberGroups = (target: Target, groups: Group[], owner?: HistorySourceOwner) => {
  const key = "upgrade.preference-spaces";
  const previous = target.sqlite.query<{ value: string }, [string]>("SELECT value FROM meta WHERE key=?").get(key);
  const state = readManifest(target.home, previous?.value);
  if (state.privateFile || groups.some((group) => group.sync === "personal")) {
    if (!owner) throw new Error("A verified private owner is required to stage personal preferences");
    const file = privateFile(historyOwnerKey(owner));
    if (state.privateFile && state.privateFile !== file) throw new Error("Private preference owner changed");
    state.privateFile = file;
  }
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

const includeProjects = async (groups: Group[], legacy: LegacyRecordSource, boards: Boards) => {
  const team = new Set(groups.filter((g) => g.sync === "team").map((g) => g.projectId));
  for (const { projectId } of [...legacy.owners, ...boards, ...(await legacy.numberProjects())]) {
    if (!team.has(projectId)) groups.push({ projectId, sync: "team", count: 0 });
    team.add(projectId);
  }
};

const stageSpaces = async (input: Input, progress?: Progress, recordInput?: RecordInput, onRecord?: RecordProgress) => {
  const preferences = { team: 0, personal: 0 };
  const records = { live: 0, tombstones: 0, pending: 0 };
  let preferenceWrites = 0;
  const result = await stageSqliteCore(input, undefined, async (target, source, legacy) => {
    const groups = await source.groups();
    const boards = recordInput ? await legacy.boards() : [];
    if (recordInput) await includeProjects(groups, legacy, boards);
    const manifest = rememberGroups(target, groups, input.privateOwner);
    for (const group of manifest.spaces.values()) {
      const file = group.sync === "team" ? "project.db" : manifest.privateFile!;
      const plan =
        recordInput && group.sync === "team"
          ? await recordPlan(target, legacy, recordInput, group.projectId, boards)
          : undefined;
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
      );
      preferences[group.sync] += staged.offset;
      if (staged.records) {
        records.live += staged.records.live;
        records.tombstones += staged.records.tombstones;
        records.pending += staged.records.pending;
      }
    }
  });
  return { ...result, preferences, preferencePagesWritten: preferenceWrites, records };
};
export const stageSqlitePreferences = (input: Input, progress?: Progress) => stageSpaces(input, progress);
export const stageSqliteRecords = (input: Input & RecordInput, progress?: RecordProgress) =>
  stageSpaces(input, undefined, input, progress);
