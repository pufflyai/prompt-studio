import type { Transaction } from "@electric-sql/pglite";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";

export const devicePreferenceFilter = "sync='device' OR project_id IS NULL OR scope='global'";

// Installed settings now follow the canonical extension across reinstalls. Keep host settings
// (empty extension ID) and independent webview scope IDs at their original addresses.
export const devicePreferenceAddress = (row: Record<string, string | number | null>) => {
  if (typeof row.extension_id !== "string" || !row.extension_id) return row;
  const extension_id = canonicalExtensionId(row.extension_id);
  const setting = String(row.key).startsWith("setting:") && (row.scope === "global" || row.scope === "user");
  return { ...row, extension_id, scope_id: setting ? extension_id : row.scope_id };
};

type Group = { projectId: string; sync: "team" | "personal"; count: number };
export type LegacyPreference = {
  scope: string;
  scope_id: string;
  extension_id: string;
  key: string;
  value: string | null;
  updated_at: string;
};

export const legacyPreferenceSource = (tx: Transaction, signature: string) => ({
  signature,
  async groups() {
    const { rows } = await tx.query<Group>(`
      SELECT project_id AS "projectId",sync,count(*)::int AS count FROM public.preferences
      WHERE NOT (${devicePreferenceFilter})
      GROUP BY project_id,sync ORDER BY project_id,sync`);
    for (const row of rows)
      if (row.sync !== "team" && row.sync !== "personal") throw new Error("Unsupported preference scope during import");
    return rows;
  },
  async *pages({ projectId, sync }: Group) {
    await tx.query(
      `DECLARE preference_rows NO SCROLL CURSOR FOR
      SELECT scope,scope_id,extension_id,key,value::text,
        to_char(updated_at,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at
      FROM public.preferences WHERE project_id=$1 AND sync=$2 AND scope <> 'global'
      ORDER BY scope,scope_id,extension_id,key`,
      [projectId, sync],
    );
    for (;;) {
      const { rows } = await tx.query<LegacyPreference>("FETCH FORWARD 1000 FROM preference_rows");
      if (rows.length) yield rows;
      if (rows.length < 1000) break;
    }
    await tx.exec("CLOSE preference_rows");
  },
});
export type LegacyPreferenceSource = ReturnType<typeof legacyPreferenceSource>;
