import type { Transaction } from "@electric-sql/pglite";

type Board = {
  projectId: string;
  extensionId: string | null;
  board: string;
  count: number;
  selected: string | null;
};
type View = { id: string; title: string; settings: unknown; filter: unknown; sorts: unknown };

export const legacyBoards = async (tx: Transaction) => {
  const builtins = await tx.query(`SELECT 1 FROM preferences WHERE scope='project'
    AND (key LIKE 'board-default:extension:%' OR key LIKE 'board-default:native:%')
    AND value->>'builtin_view_id' IS NOT NULL LIMIT 1`);
  if (builtins.rows.length) throw new Error("Unresolved legacy built-in board selection");
  const { rows } = await tx.query<Board>(`
    SELECT project_id AS "projectId", extension_id AS "extensionId", board_id AS board, count(*)::int AS count,
      max(id) FILTER (WHERE is_default) AS selected
    FROM board_views GROUP BY project_id,extension_id,board_id ORDER BY project_id,extension_id,board_id`);
  return rows;
};

export async function* legacyViewPages(tx: Transaction, { projectId, extensionId, board }: Board) {
  await tx.query(
    `DECLARE legacy_views NO SCROLL CURSOR FOR
    SELECT id,title,settings,filter,sorts FROM board_views
    WHERE project_id=$1 AND extension_id IS NOT DISTINCT FROM $2 AND board_id=$3
    ORDER BY sort_order,created_at,id`,
    [projectId, extensionId, board],
  );
  for (;;) {
    const { rows } = await tx.query<View>("FETCH FORWARD 1000 FROM legacy_views");
    if (rows.length) yield rows;
    if (rows.length < 1000) break;
  }
  await tx.exec("CLOSE legacy_views");
}
