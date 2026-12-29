import { Database } from "bun:sqlite";
import assert from "node:assert/strict";
import { rename } from "node:fs/promises";

import { join } from "node:path";

import { createTextLogOwnerFixture } from "pst-db-migration/tools";

const [action, home] = process.argv.slice(2);
assert(home, "Supply an isolated test home");
const database = join(home, "pstdio.db");
const count = 90_000;

if (action === "seed") {
  const legacy = await createTextLogOwnerFixture(home);
  try {
    await legacy.pglite.exec(`INSERT INTO projects (id,name,shorthand,created_at,updated_at)
      VALUES ('upgrade-repro','Upgrade fixture','UP','2026-11-20T12:00:00Z','2026-11-20T12:00:00Z')`);
    await legacy.pglite.exec(`INSERT INTO storage_personal_history (workbench_id,extension_id,device_id,kind,record_id,value,seed_id,pending_id)
      SELECT 'upgrade-repro','history','test-device','sessions','session-'||n,jsonb_build_object('id',n),'seed-'||n,'pending-'||n
      FROM generate_series(1,${count}) n;
      INSERT INTO storage_personal_history_sources
        (workbench_id,extension_id,source_id,kind,device_id,record_id,value,seed_id,entry_id,sequence,entry_index)
      SELECT workbench_id,extension_id,'test-device',kind,device_id,record_id,value,seed_id,'accepted-'||record_id,1701,7
      FROM storage_personal_history`);
  } finally {
    await legacy.close();
  }
  await rename(legacy.path, database);
} else if (action === "verify") {
  const db = new Database(database, { readonly: true });
  try {
    assert.deepEqual(db.query("SELECT name FROM projects WHERE id='upgrade-repro'").all(), [
      { name: "Verified upgrade" },
    ]);
    assert.deepEqual(
      db
        .query(
          "SELECT (SELECT count(*) FROM history_rows) AS history,(SELECT count(*) FROM history_sources) AS sources",
        )
        .all(),
      [{ history: count, sources: 0 }],
    );
    assert.deepEqual(db.query("PRAGMA integrity_check").values(), [["ok"]]);
  } finally {
    db.close();
  }
} else throw new Error("Choose seed or verify");
