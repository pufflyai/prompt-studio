import type { Transaction } from "@electric-sql/pglite";

type Skill = { id: string; name: string; description: string };
type File = {
  id: string;
  path: string | null;
  skillId: string;
  projectId: string;
  storagePath: string;
  hash: string | null;
  size: string;
  mediaType: string;
};

export const legacySkillGroups = async (tx: Transaction) => {
  const { rows } = await tx.query<{ projectId: string; count: number; uniqueNames: number }>(`
  SELECT project_id AS "projectId",count(*)::int AS count,count(DISTINCT name)::int AS "uniqueNames"
  FROM skills WHERE deleted_at IS NULL GROUP BY project_id ORDER BY project_id`);
  if (rows.some((row) => row.uniqueNames !== row.count)) throw new Error("Duplicate legacy project skill names");
  return rows;
};

export async function* legacySkillPages(tx: Transaction, projectId: string) {
  await tx.query(
    `DECLARE legacy_skills NO SCROLL CURSOR FOR
 SELECT id,name,description FROM skills WHERE project_id=$1 AND deleted_at IS NULL ORDER BY id`,
    [projectId],
  );
  for (;;) {
    const { rows } = await tx.query<Skill>("FETCH FORWARD 32 FROM legacy_skills");
    if (!rows.length) break;
    const { rows: files } = await tx.query<File>(
      `
   SELECT id,path,substring(owner FROM 7) AS "skillId",project_id AS "projectId",storage_path AS "storagePath",
     hash,size_bytes AS size,coalesce(mime_type,'text/plain') AS "mediaType"
   FROM files WHERE owner=ANY($1::text[]) AND scope IS NULL ORDER BY owner,path,id`,
      [rows.map((row) => `skill:${row.id}`)],
    );
    if (files.some((file) => file.projectId !== projectId || !file.path))
      throw new Error("Invalid legacy skill file membership");
    yield rows.map((row) => ({ ...row, files: files.filter((file) => file.skillId === row.id) }));
    if (rows.length < 32) break;
  }
  await tx.exec("CLOSE legacy_skills");
}
