import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";

// Version 1 already copied the shared layout. Its retained map can now be older
// than the ordinary fields. Earlier versions still need to promote the map.
export const migrateLayouts = ({ records }: ExtensionStorageApi) =>
  records.migrate(2, async (previous) => {
    let after: string | undefined;
    do {
      const page = await records.query({ kind: "layout", limit: 100, after });
      for (const row of page.rows) {
        const { $legacyMap, ...fields } = row.value;
        if (!$legacyMap || typeof $legacyMap !== "object" || Array.isArray($legacyMap) || $legacyMap.version !== 1)
          continue;
        const replace = previous < 1 || fields.version !== 1 ? $legacyMap : fields;
        const result = await records.commit({
          operationId: crypto.randomUUID(),
          observed: row.at,
          conditional: true,
          localGuards: [{ id: row.id, at: row.at }],
          edits: [{ kind: "layout", id: row.id, replace }],
        });
        if (result.state === "refused") throw new Error("The canvas layout changed. Retry the upgrade.");
      }
      after = page.next ?? undefined;
    } while (after);
  });
