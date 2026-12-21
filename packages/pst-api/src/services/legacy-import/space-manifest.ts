import { existsSync } from "node:fs";
import { join } from "node:path";
import type { LegacyPreferenceSource, LegacyRecordSource, stageSqliteCore } from "pst-db";
import type { HistorySourceOwner } from "pst-db/sqlite";
import { z } from "zod";
import { historyOwnerKey } from "../core-records/history/identity";
import { requestHash } from "../records/identity";
import { privateFile } from "../records/space-file";
import type { HistoryPlan } from "./private-history";

type Group = Awaited<ReturnType<LegacyPreferenceSource["groups"]>>[number];
type Target = Parameters<NonNullable<Parameters<typeof stageSqliteCore>[2]>>[0];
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
export const rememberGroups = (
  target: Target,
  groups: Group[],
  histories: HistoryPlan[],
  owner?: HistorySourceOwner,
) => {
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

export const includeProjects = async (
  groups: Group[],
  legacy: LegacyRecordSource,
  target: Target,
  enabled: boolean,
) => {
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

export const spaceTasks = (manifest: ReturnType<typeof rememberGroups>, histories: HistoryPlan[]) => {
  const tasks = [...manifest.spaces.values()].map((group) => ({
    group,
    file: group.sync === "team" ? "project.db" : manifest.privateFile!,
  }));
  for (const { projectId, file } of histories)
    if (!tasks.some((t) => t.group.projectId === projectId && t.file === file))
      tasks.push({ group: { projectId, sync: "personal", count: 0 }, file });
  return tasks;
};
