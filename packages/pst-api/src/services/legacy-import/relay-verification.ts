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

const verifyProject = (target: Target, projectId: string, expected: Meta["legacy"], mark = false) => {
  const store = openPreferenceStage(target.home, projectId, "project.db");
  try {
    const meta = store.meta();
    if (meta.joined || meta.saveN || meta.appliedSeq || !expected || !isDeepStrictEqual(meta.legacy, expected))
      throw new Error("Legacy project changed after verification");
    if (store.idx.db.query("PRAGMA quick_check").values()[0]?.[0] !== "ok")
      throw new Error("SQLite Records integrity check failed");
    if (mark && !expected.state) {
      const verified = { ...expected, state: "converted" };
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
  const projects = new Map<string, Meta["legacy"]>();
  const joined = new Set<string>();
  return {
    accept(group: { projectId: string; sync: string }, plan: RecordPlan | undefined, legacy: Meta["legacy"]) {
      if (group.sync !== "team" || !plan || !legacy || plan.projectId !== group.projectId)
        throw new Error("Unverified legacy relay space");
      if (plan.relay) joined.add(group.projectId);
      else if (legacy.state || legacy.owners || legacy.pending || plan.owners.some((owner) => owner.joined))
        throw new Error("Unexpected relay state on a local project");
      const expected = localKinds(plan);
      if (!isDeepStrictEqual(legacy.localOnlyKinds, expected))
        throw new Error("Invalid local-only conversion metadata");
      projects.set(group.projectId, legacy);
    },
    finish(target: Target) {
      if (!joined.size || joined.size !== requested.length || requested.some((p) => !joined.has(p.workbenchId)))
        throw new Error("Missing legacy relay space");
      // Check every space before marking any joined project. Offline projects
      // retain their local orderer and use normal first sync when they join.
      for (const [projectId, legacy] of projects) verifyProject(target, projectId, legacy);
      for (const [projectId, legacy] of projects)
        if (joined.has(projectId)) verifyProject(target, projectId, legacy, true);
    },
  };
};
