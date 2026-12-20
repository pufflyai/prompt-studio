import { lstatSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { stageSqliteCore } from "pst-db";
import { serviceAddress } from "pst-sync/relay";
import { type Meta, openStore } from "pstdio-records";
import { historyOwnerKey } from "../core-records/history/identity";
import { coreKinds } from "../core-records/kinds";
import { requestHash } from "../records/identity";
import { recordKindDeclarations } from "../records/kind-declarations";
import { privateFile, segment } from "../records/space-file";
import { localKinds } from "./local-items";
import type { RecordInput, RecordPlan } from "./record-stage";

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
  relay?: { projectId: string; spaceOwner: string; origin: string; owners: unknown[] };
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

// Retain import checkpoints until every project and the core database have passed.
// After a crash the same locked clone must verify every page again before retry.
export const relayVerification = (requested: RecordInput["projects"]) => {
  const spaces: StagedSpace[] = [];
  const acceptPrivate = (projectId: string, file: string, expected: Meta["legacy"]) => {
    if (
      !expected ||
      expected.rows ||
      expected.pending ||
      !isDeepStrictEqual(expected.localOnlyKinds, ["core/preference"])
    )
      throw new Error("Unverified legacy private space");
    const project = requested.find((p) => p.workbenchId === projectId);
    if (!project) {
      if (expected.state || expected.owners) throw new Error("Unexpected offline private relay state");
      spaces.push({ projectId, file, expected });
      return;
    }
    if (file !== privateFile(historyOwnerKey(project))) throw new Error("Unexpected private relay account");
    // Preferences were local in v1. A frozen private document that is missing
    // here will prevent automatic founding when the transport checks the heads.
    const relay = { projectId, spaceOwner: project.accountId, origin: serviceAddress(project.relayOrigin), owners: [] };
    if (expected.state) {
      const { projectId, spaceOwner, origin, owners } = expected;
      if (!isDeepStrictEqual({ projectId, spaceOwner, origin, owners }, relay))
        throw new Error("Unexpected private relay state");
    }
    spaces.push({ projectId, file, expected, relay });
  };
  const joined = new Set<string>();
  return {
    accept(
      group: { projectId: string; sync: string },
      file: string,
      plan: RecordPlan | undefined,
      legacy: Meta["legacy"],
    ) {
      if (group.sync === "personal") return acceptPrivate(group.projectId, file, legacy);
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
      if (!joined.size || joined.size !== requested.length || requested.some((p) => !joined.has(p.workbenchId)))
        throw new Error("Missing legacy relay space");
      // Check every space before marking any joined project. Offline projects
      // retain their local orderer and use normal first sync when they join.
      for (const space of spaces) verifySpace(target, space);
      for (const space of spaces) if (joined.has(space.projectId)) verifySpace(target, space, true);
    },
  };
};
