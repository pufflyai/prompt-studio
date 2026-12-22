import { isDeepStrictEqual } from "node:util";
import type { LegacyRecordSource } from "pstdio-legacy-import";
import { claimHistorySource, historySourceCount, historySourceOwner } from "../sqlite-services/history-ownership";
import type { openSqliteDatabase } from "./connection.sqlite";

export const stageOwnership = async (
  { db, sqlite }: ReturnType<typeof openSqliteDatabase>,
  records: LegacyRecordSource,
) => {
  let count = 0;
  const sessions = sqlite.query<{ project_id: string | null }, [string]>("SELECT project_id FROM sessions WHERE id=?");
  const workspaces = sqlite.query<{ project_id: string | null }, [string]>(
    "SELECT project_id FROM workspaces WHERE id=?",
  );
  for await (const page of records.historyClaims()) {
    db.transaction((tx) => {
      for (const claim of page) {
        const { id, kind, projectId, owner } = claim;
        const row = (kind === "session" ? sessions : workspaces).get(id);
        if (row && row.project_id !== projectId)
          throw new Error("Legacy history source belongs to a different project");
        if (!claimHistorySource(tx, claim, owner)) throw new Error("Legacy history source owner changed");
        const saved = historySourceOwner(tx, kind, id);
        if (!isDeepStrictEqual(saved, { projectId, owner }))
          throw new Error("History source owner verification failed");
      }
    });
    count += page.length;
  }
  if (historySourceCount(db) !== count) throw new Error("Unresolved history source owner claims");
};
