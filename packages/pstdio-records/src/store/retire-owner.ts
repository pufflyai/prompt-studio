import type { Database } from "bun:sqlite";

// Only a never-synced space may forget the tombstones left by an explicit
// uninstall. A shared replica must keep them to reject delayed writes.
export const retireLocalOwner = (db: Database, owner: string, migrationReceipt?: string) => {
  const migration = `core:migration:${owner}`;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(owner) || owner === "core") throw new Error("Invalid extension owner");
  db.transaction(() => {
    if (
      db.query("SELECT 1 FROM items WHERE (owner=? OR id=?) AND vdel=0 LIMIT 1").get(owner, migration) ||
      db.query("SELECT 1 FROM pending LIMIT 1").get()
    )
      throw new Error("Extension still has live records or pending operations");
    db.query("DELETE FROM items WHERE owner=? OR id=?").run(owner, migration);
    db.query("DELETE FROM staged WHERE owner=? OR json_extract(expected,'$.internal.ownerId')=?").run(owner, owner);
    const prefix = `asset:${owner}:`;
    db.query(
      "DELETE FROM outcomes WHERE substr(save,1,length(?1))=?1 OR json_extract(detail,'$.admission.ownerId')=?2 OR save=?3",
    ).run(prefix, owner, migrationReceipt ?? null);
  })();
};
