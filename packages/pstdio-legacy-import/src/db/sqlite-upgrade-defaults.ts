import type { Transaction } from "@electric-sql/pglite";
import { coreOwnerId } from "pst-sync/records";
import { loadFileDocument } from "../services/extension-storage/document-file-persistence";
import type { documentFilesFor } from "../services/extension-storage/document-files";
import type { documents } from "./schemas/documents";
import type { LegacyRecordSource } from "./sqlite-upgrade-records";
import { anonymousSeenPages } from "./sqlite-upgrade-seen";

export const defaultChoicePattern = '["host-local-migration","default-extension",%';
type Files = ReturnType<typeof documentFilesFor>;
type Receipt = typeof documents.$inferSelect & { project_id: string };

const readChoice = async (files: Files, row: Receipt) => {
  const identity = JSON.parse(row.key);
  const id = identity?.[2];
  if (
    typeof id !== "string" ||
    !id.trim() ||
    row.key !== JSON.stringify(["host-local-migration", "default-extension", id]) ||
    row.target !== null ||
    row.room_of !== null
  )
    throw new Error("Invalid legacy default extension choice");
  const { document } = await loadFileDocument(files, row.project_id, row);
  try {
    const choices = document.getMap("data-migrations");
    if (
      document.store.pendingStructs ||
      document.store.pendingDs ||
      document.share.size !== 1 ||
      choices.size !== 1 ||
      choices.get("adopted") !== 1
    )
      throw new Error("Invalid legacy default extension receipt");
    return id;
  } finally {
    document.destroy();
  }
};

// Include host-local choices in the same resumable copy and read-back as ordinary device preferences.
export async function* devicePreferencePages(
  tx: Transaction,
  files: Files,
  records: LegacyRecordSource,
  startedAt: number,
) {
  yield* anonymousSeenPages(records, startedAt);
  await tx.query(
    `DECLARE default_choices NO SCROLL CURSOR FOR
    SELECT d.*, o.project_id FROM documents d JOIN owners o ON o.id=d.owner_id
    WHERE d.kind='local' AND o.extension_id=$1 AND d.key LIKE $2 ORDER BY d.id`,
    [coreOwnerId, defaultChoicePattern],
  );
  for (;;) {
    const { rows } = await tx.query<Receipt>("FETCH FORWARD 1000 FROM default_choices");
    if (!rows.length) break;
    const page = [];
    for (const row of rows) {
      const extensionId = await readChoice(files, row);
      page.push({
        scope: "project",
        scope_id: row.project_id,
        project_id: row.project_id,
        extension_id: "core",
        key: `default-extension:${extensionId}`,
        value: "true",
        updated_at: new Date(startedAt).toISOString(),
      });
    }
    yield page;
  }
  await tx.exec("CLOSE default_choices");
}
