import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "../db/connection.pglite";
import { createTextLogOwnerFixture } from "../db/log-owner-upgrade.fixture";
import { readPrivateIndex, stagePrivateIndex } from "./private-history";

const owner = { projectId: "project", accountId: "alice", managerOrigin: "https://manager.example/one" };
const value = {
  id: "recent",
  project_id: "project",
  device: { id: "laptop", ownerId: "alice" },
  title: "Local session 🧪",
};
const encoded = JSON.stringify(["pstdio.personal-history.logs-v2", owner.managerOrigin, owner.accountId]);

test("0.48 keeps local history separate from the retired delivery state and refuses uncertain identities", async () => {
  const root = await mkdtemp(join(tmpdir(), "private-048-"));
  const path = join(root, "private.sqlite");
  try {
    const old = await createTextLogOwnerFixture(root, 7);
    try {
      await old.pglite.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('project','Before','P','2026-11-01','2026-11-01')",
      );
      await old.pglite.query(
        `INSERT INTO storage_personal_history(workbench_id,extension_id,device_id,kind,record_id,value,pending_id)
   VALUES ('project',$1,'laptop','sessions','recent',$2,'old-save')`,
        [encoded, JSON.stringify(value)],
      );
      await old.pglite.query(
        `INSERT INTO storage_personal_history_sources(workbench_id,extension_id,source_id,kind,device_id,record_id,value,entry_id,sequence,entry_index)
   VALUES ('project',$1,'laptop','sessions','laptop','recent','{}','old-entry',3,0)`,
        [encoded],
      );
    } finally {
      await old.close();
    }
    const source = await createDb({ path: old.path });
    try {
      const db = new Database(path);
      try {
        await stagePrivateIndex(source.pglite, db);
        expect((await source.pglite.query("SELECT 1 FROM history_sources")).rows).toHaveLength(0);
        expect((await source.pglite.query("SELECT pending_id FROM history_rows")).rows).toEqual([{ pending_id: null }]);
      } finally {
        db.close();
      }
      const reopened = new Database(path);
      try {
        const read = (who: typeof owner) => readPrivateIndex(reopened, who, "sessions", "laptop", "recent");
        expect(read(owner)).toEqual(value);
        expect(read({ ...owner, managerOrigin: "https://manager.example/two" })).toBeUndefined();
        expect(read({ ...owner, accountId: "bob" })).toBeUndefined();
        expect(read({ ...owner, projectId: "elsewhere" })).toBeUndefined();
        await stagePrivateIndex(source.pglite, reopened);
        for (const patch of [
          { id: "other" },
          { project_id: "other" },
          { device: { id: "laptop", ownerId: "bob" } },
          { device: { id: "other", ownerId: "alice" } },
          { device: null },
        ]) {
          await source.pglite.query("UPDATE history_rows SET value=$1", [JSON.stringify({ ...value, ...patch })]);
          await expect(stagePrivateIndex(source.pglite, reopened)).rejects.toThrow("Uncertain private history owner");
          expect(read(owner)).toEqual(value);
        }
        await source.pglite.query("UPDATE history_rows SET value=$1", [JSON.stringify(value)]);
        await source.pglite.query("UPDATE owners SET extension_id='history' WHERE extension_id=$1", [encoded]);
        await expect(stagePrivateIndex(source.pglite, reopened)).rejects.toThrow("Uncertain private history owner");
        expect(read(owner)).toEqual(value);
      } finally {
        reopened.close();
      }
    } finally {
      await source.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
