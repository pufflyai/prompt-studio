import { and, eq, inArray, isNull } from "drizzle-orm";
import type { DbClient } from "../../../db/connection.pglite";
import { files as fileRows, skills } from "../../../db/schemas.pg";

type SkillRow = typeof skills.$inferSelect;
type SkillFileRow = SkillFileMembership;

type SkillFileMembership = { path: string; file_id: string };

type SkillRecord = SkillRow & {
  files: SkillFileMembership[];
};

const sortFiles = (rows: SkillFileRow[]) =>
  rows
    .map<SkillFileMembership>((row) => ({ path: row.path, file_id: row.file_id }))
    .sort((a, b) => {
      if (a.path === "SKILL.md") return -1;
      if (b.path === "SKILL.md") return 1;
      return a.path.localeCompare(b.path);
    });

const loadFilesBySkillIds = async (db: DbClient, skillIds: string[]) => {
  if (skillIds.length === 0) return new Map<string, SkillFileMembership[]>();

  const rows = await db
    .select({ owner: fileRows.owner, path: fileRows.path, file_id: fileRows.id })
    .from(fileRows)
    .where(
      and(
        inArray(
          fileRows.owner,
          skillIds.map((id) => `skill:${id}`),
        ),
        isNull(fileRows.scope),
      ),
    );
  const grouped = new Map<string, SkillFileRow[]>();

  for (const row of rows) {
    if (row.path === null) continue;
    const id = row.owner!.slice("skill:".length);
    const list = grouped.get(id) ?? [];
    list.push({ path: row.path, file_id: row.file_id });
    grouped.set(id, list);
  }

  const result = new Map<string, SkillFileMembership[]>();
  for (const [skillId, items] of grouped) result.set(skillId, sortFiles(items));
  return result;
};

const decorate = (row: SkillRow, files: SkillFileMembership[]): SkillRecord => ({ ...row, files });

export const createSkillsDBService = (db: DbClient) => {
  const list = async (projectId: string) => {
    const rows = await db
      .select()
      .from(skills)
      .where(and(eq(skills.project_id, projectId), isNull(skills.deleted_at)))
      .orderBy(skills.name);
    const filesById = await loadFilesBySkillIds(
      db,
      rows.map((r) => r.id),
    );
    return rows.map((row) => decorate(row, filesById.get(row.id) ?? []));
  };

  const getByName = async (projectId: string, name: string) => {
    const [row] = await db
      .select()
      .from(skills)
      .where(and(eq(skills.project_id, projectId), eq(skills.name, name), isNull(skills.deleted_at)));
    if (!row) return null;
    const filesById = await loadFilesBySkillIds(db, [row.id]);
    return decorate(row, filesById.get(row.id) ?? []);
  };

  return { list, getByName };
};
