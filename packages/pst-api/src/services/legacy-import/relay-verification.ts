import { lstatSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { stageSqliteCore } from "pst-db";
import { type Meta, openStore } from "pstdio-records";
import { coreKinds } from "../core-records/kinds";
import { requestHash } from "../records/identity";
import { recordKindDeclarations } from "../records/kind-declarations";
import { segment } from "../records/space-file";
import { localKinds } from "./local-items";
import type { HistoryPlan } from "./private-history";
import { privateRelay } from "./private-relay";
import type { RecordInput, RecordPlan } from "./record-stage";
import { privateLocalKinds } from "./seen";

export const openPreferenceStage = (home: string, projectId: string, file: string) => {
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

type Target = Parameters<NonNullable<Parameters<typeof stageSqliteCore>[3]>>[0];
export const verifyStagingState = (legacy: Meta["legacy"], signature: string, verifyRelay: boolean) => {
  if (legacy?.foundingStateId !== undefined)
    throw new Error("Cannot restage a converted space after publication started");
  if (!legacy?.state) return;
  const { verification, ...before } = legacy;
  if (
    !verifyRelay ||
    legacy.state !== "converted" ||
    legacy.signature !== signature ||
    requestHash(before) !== verification
  )
    throw new Error("Cannot restage a converted space");
};

type StagedSpace = {
  projectId: string;
  file: string;
  expected: Meta["legacy"];
  relay?: Awaited<ReturnType<typeof privateRelay>>;
};
const verifySpace = (target: Target, { projectId, file, expected, relay }: StagedSpace, mark = false) => {
  const store = openPreferenceStage(target.home, projectId, file);
  try {
    const meta = store.meta();
    if (meta.joined || meta.saveN || meta.appliedSeq || !expected || !isDeepStrictEqual(meta.legacy, expected))
      throw new Error("Legacy project changed after verification");
    if (store.idx.db.query("PRAGMA quick_check").values()[0]?.[0] !== "ok")
      throw new Error("SQLite Records integrity check failed");
    if (mark && !expected.state) {
      const verified = { ...expected, ...relay, state: "converted" };
      store.commit({ meta: { legacy: { ...verified, verification: requestHash(verified) } } });
    }
    store.checkpoint();
  } finally {
    store.close();
  }
};

const verifyLayout = (home: string, spaces: StagedSpace[]) => {
  const expected = new Map<string, Set<string>>();
  for (const { projectId, file } of spaces) {
    const files = expected.get(projectId) ?? new Set<string>();
    files.add(file);
    // stageDeviceLinks validates this optional device-only database under
    // the same project signature, including an empty device link set.
    if (file === "project.db") files.add("local-unclaimed.db");
    expected.set(projectId, files);
  }
  const root = join(home, "records");
  if (!lstatSync(root, { throwIfNoEntry: false }) && !expected.size) return;
  if (!lstatSync(root).isDirectory()) throw new Error("Unexpected SQLite records directory");
  for (const id of readdirSync(root)) {
    const files = expected.get(id);
    const folder = join(root, id);
    if (!files || !lstatSync(folder).isDirectory()) throw new Error("Unexpected SQLite records project");
    for (const name of readdirSync(folder)) {
      const entry = lstatSync(join(folder, name));
      const valid = [...files].some(
        (file) =>
          name === file ||
          name === `${file}.writer.sqlite` ||
          name === `${file}-wal` ||
          name === `${file}-shm` ||
          name === `${file}.documents`,
      );
      if (!valid || (name.endsWith("-wal") && entry.size)) throw new Error("Unexpected SQLite records file");
    }
  }
};

// Retain import checkpoints until every project and the core database have passed.
// After a crash the same locked clone must verify every page again before retry.
export const relayVerification = (input: RecordInput, allowOffline = false) => {
  const spaces: StagedSpace[] = [];
  const requested = input.projects;
  const acceptPrivate = async (
    projectId: string,
    file: string,
    expected: Meta["legacy"],
    history?: HistoryPlan,
    rows?: { items: number; pending: number },
  ) => {
    if (
      !expected ||
      (expected.rows ?? 0) !== (rows?.items ?? 0) ||
      (expected.pending ?? 0) !== (rows?.pending ?? 0) ||
      !isDeepStrictEqual(expected.localOnlyKinds, privateLocalKinds(history))
    )
      throw new Error("Unverified legacy private space");
    const relay = await privateRelay(input, projectId, file, history);
    if (!relay) {
      if (expected.state || expected.owners) throw new Error("Unexpected offline private relay state");
      spaces.push({ projectId, file, expected });
      return;
    }
    if (expected.state) {
      const { projectId, spaceOwner, origin, owners } = expected;
      if (!isDeepStrictEqual({ projectId, spaceOwner, origin, owners }, relay))
        throw new Error("Unexpected private relay state");
    }
    spaces.push({ projectId, file, expected, relay });
  };
  const joined = new Set<string>();
  return {
    async accept(
      group: { projectId: string; sync: string },
      file: string,
      plan: RecordPlan | undefined,
      legacy: Meta["legacy"],
      history?: HistoryPlan,
      rows?: { items: number; pending: number },
    ) {
      if (group.sync === "personal") return acceptPrivate(group.projectId, file, legacy, history, rows);
      if (file !== "project.db" || group.sync !== "team" || !plan || !legacy || plan.projectId !== group.projectId)
        throw new Error("Unverified legacy relay space");
      if (plan.relay) joined.add(group.projectId);
      else if (legacy.state || legacy.owners || legacy.pending || plan.owners.some((owner) => owner.joined))
        throw new Error("Unexpected relay state on a local project");
      const expected = localKinds(plan);
      if (!isDeepStrictEqual(legacy.localOnlyKinds, expected))
        throw new Error("Invalid local-only conversion metadata");
      spaces.push({ projectId: group.projectId, file, expected: legacy });
    },
    finish(target: Target) {
      if (
        (!joined.size && !allowOffline) ||
        joined.size !== requested.length ||
        requested.some((p) => !joined.has(p.workbenchId))
      )
        throw new Error("Missing legacy relay space");
      // Check every space before marking any joined project. Offline projects
      // retain their local orderer and use normal first sync when they join.
      for (const space of spaces) verifySpace(target, space);
      for (const space of spaces) if (joined.has(space.projectId)) verifySpace(target, space, true);
      if (allowOffline) verifyLayout(target.home, spaces);
    },
  };
};
