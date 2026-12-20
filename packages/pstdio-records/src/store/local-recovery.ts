import type { Database } from "bun:sqlite";
import { applyVisible } from "../core/merge";
import type { Save } from "../core/types";
import type { DocumentStorage } from "./document-storage";

// No shared operation existed for a local-only item. Keep its file until explicit
// dismissal or deletion of this space, independently of terminal outcome eviction.
export const recoveryOwner = '["records-internal","legacy-recovery"]';

export const retainLocalItems = (db: Database, documents: DocumentStorage, drafts?: Save[]) => {
  if (!drafts?.length) return;
  const insert = db.query("INSERT INTO staged(owner,operation,expected,at) VALUES (?,?,?,?)");
  for (const draft of drafts) {
    if (!draft.legacyCreate || draft.changes.length !== 1) throw new Error("Invalid local recovery item");
    insert.run(recoveryOwner, draft.changes[0].id, JSON.stringify([documents.write(draft)]), Date.now());
  }
};

export const recoveryIds = (db: Database, after: string) =>
  db
    .query<{ operation: string }, [string, string]>(
      "SELECT operation FROM staged WHERE owner=? AND operation>? ORDER BY operation LIMIT 200",
    )
    .all(recoveryOwner, after)
    .map((row) => row.operation);

const readDraft = (documents: DocumentStorage, id: string, expected: string) => {
  const draft: Save = documents.read(JSON.parse(expected)[0]);
  if (!draft.legacyCreate || draft.changes.length !== 1 || draft.changes[0].id !== id)
    throw new Error("Invalid stored local recovery item");
  return draft;
};

export const recoveredItem = (db: Database, documents: DocumentStorage, id: string) => {
  const row = db
    .query<{ expected: string }, [string, string]>("SELECT expected FROM staged WHERE owner=? AND operation=?")
    .get(recoveryOwner, id);
  if (!row) return;
  const change = readDraft(documents, id, row.expected).changes[0];
  const texts = {};
  return { id, kind: change.kind, val: applyVisible({}, change, texts), texts };
};

export function* localRecoveryDrafts(db: Database, documents: DocumentStorage) {
  const rows = db.query<{ operation: string; expected: string }, [string]>(
    "SELECT operation,expected FROM staged WHERE owner=?",
  );
  for (const row of rows.iterate(recoveryOwner)) yield readDraft(documents, row.operation, row.expected);
}
