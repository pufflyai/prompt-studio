import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "../../db/connection.pglite";
import { copyClosedHome, restoreBackup, verifyBackup } from "./backup";
import { compareInventory, inventoryHome } from "./inventory";

test("backup, refusal, interruption and rollback use separate homes and preserve a closed owner", async () => {
  const root = await mkdtemp(join(tmpdir(), "isolated-upgrade-"));
  const home = join(root, "source");
  const path = join(home, "pstdio.db");
  const archive = join(root, "backup");
  const db = await createDb({ path });
  const noAsset = async () => {
    throw Error("unexpected asset");
  };
  let originalInventory: Awaited<ReturnType<typeof inventoryHome>>;
  try {
    try {
      await db.pglite.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Before','P',now(),now())",
      );
      originalInventory = await inventoryHome(db.pglite, noAsset);
      await mkdir(join(home, "storage"), { recursive: true });
      await writeFile(join(home, "storage", "attachment"), "retained");
      await expect(copyClosedHome(home, archive)).rejects.toThrow("in use");
    } finally {
      await db.close();
    }
    await expect(copyClosedHome(home, join(home, "nested"))).rejects.toThrow("separate");
    await expect(copyClosedHome(home, archive, { available: () => 0 })).rejects.toThrow("space");
    await expect(
      copyClosedHome(home, archive, {
        beforePublish: () => {
          throw Error("interrupt");
        },
      }),
    ).rejects.toThrow("interrupt");
    expect((await readdir(root)).filter((name) => name.startsWith(".backup-"))).toEqual([]);
    await expect(verifyBackup(archive)).rejects.toThrow();
    const lock = join(home, "pstdio.db.lock");
    await rename(lock, join(root, "held"));
    const initial = await readdir(home);
    await expect(copyClosedHome(home, archive)).rejects.toThrow("fence");
    expect(await readdir(home)).toEqual(initial);
    await rename(join(root, "held"), lock);
    const original = await copyClosedHome(home, archive);
    expect(await verifyBackup(archive)).toEqual(original);
    await writeFile(join(home, "storage", "attachment"), "after");
    await expect(restoreBackup(archive, home)).rejects.toThrow();
    expect(await readFile(join(home, "storage", "attachment"), "utf8")).toBe("after");
    const restored = join(root, "restored");
    await restoreBackup(archive, restored);
    expect(await readFile(join(restored, "storage", "attachment"), "utf8")).toBe("retained");
    const reopened = await createDb({ path: join(restored, "pstdio.db") });
    try {
      compareInventory(originalInventory, await inventoryHome(reopened.pglite, noAsset));
      expect((await reopened.pglite.query("SELECT name FROM projects")).rows).toEqual([{ name: "Before" }]);
    } finally {
      await reopened.close();
    }
    await writeFile(join(archive, "home", "storage", "attachment"), "modified");
    expect((await readdir(root)).filter((name) => name.startsWith(".backup-"))).toEqual([]);
    await expect(verifyBackup(archive)).rejects.toThrow("mismatch");
    await expect(restoreBackup(archive, join(root, "corrupt"))).rejects.toThrow("mismatch");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 90000);

test("a recovery-only folder cannot become a full backup", async () => {
  const root = await mkdtemp(join(tmpdir(), "isolated-recovery-"));
  try {
    const home = join(root, "source");
    await mkdir(join(home, "storage"), { recursive: true });
    await expect(copyClosedHome(home, join(root, "archive"))).rejects.toThrow("Incomplete");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
