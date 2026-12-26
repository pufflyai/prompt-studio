import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "./open-database";
import { markCurrentBaseline } from "./pglite-home-recovery";
import { acquirePgliteLock } from "./pglite-lock";
import { requireCloneCapacity, withSqliteUpgradeClone } from "./sqlite-upgrade-clone";

let home: string;
const options = () => ({ home, startedAt: 123, release: "0.53.0" });
const source = () => join(home, "pstdio.db");
const backup = () => join(home, "backups", "sqlite-upgrade-123");
beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), "ps-upgrade-")));
});
afterEach(() => rm(home, { recursive: true, force: true }));

test("the legacy engine writes only to the private clone and a restart keeps its progress", async () => {
  const db = await createDb({ path: source() });
  try {
    await db.pglite.exec("CREATE TABLE clone_probe(id int)");
  } finally {
    await db.close();
  }
  for (const name of ["documents", "index-nodes", "recovery"]) {
    const dir = `${source()}-${name}`;
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "probe"), "abc");
  }
  await writeFile(join(home, "account.json"), "outside");
  await withSqliteUpgradeClone(options(), async ({ path, work }) => {
    expect(path).toBe(join(backup(), "work", "pstdio.db"));
    expect(() => acquirePgliteLock(source())).toThrow("in use");
    expect(await readdir(work)).not.toContain("account.json");
    const opened = await createDb({ path });
    try {
      await opened.pglite.exec("INSERT INTO clone_probe VALUES (42)");
    } finally {
      await opened.close();
    }
    await writeFile(`${path}-documents/probe`, "changed");
  });
  const manifest = JSON.parse(await readFile(join(backup(), "backup.json"), "utf8"));
  expect(manifest.release).toBe("0.53.0");
  expect(manifest.files.find((f: { path: string }) => f.path === "pstdio.db-documents/probe")).toEqual({
    path: "pstdio.db-documents/probe",
    bytes: 3,
    sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  });
  await withSqliteUpgradeClone(options(), async ({ path }) => {
    expect(await readFile(`${path}-documents/probe`, "utf8")).toBe("changed");
    for (const name of ["index-nodes", "recovery"]) expect(await readFile(`${path}-${name}/probe`, "utf8")).toBe("abc");
    const opened = await createDb({ path });
    try {
      expect((await opened.pglite.query("SELECT * FROM clone_probe")).rows).toEqual([{ id: 42 }]);
    } finally {
      await opened.close();
    }
  });
  expect(await readFile(`${source()}-documents/probe`, "utf8")).toBe("abc");
  const original = await createDb({ path: source() });
  try {
    expect((await original.pglite.query("SELECT * FROM clone_probe")).rows).toEqual([]);
  } finally {
    await original.close();
  }
}, 30000);

test("incomplete staging never becomes input, and a changed original blocks resume", async () => {
  await mkdir(source());
  await writeFile(join(source(), "PG_VERSION"), "17");
  await markCurrentBaseline(source());
  await mkdir(join(`${backup()}.partial`, "work"), { recursive: true });
  await writeFile(join(`${backup()}.partial`, "work", "junk"), "partial");
  await expect(
    withSqliteUpgradeClone(options(), async () => {
      expect(await readdir(join(backup(), "work"))).not.toContain("junk");
      throw new Error("interrupted");
    }),
  ).rejects.toThrow("interrupted");
  await writeFile(join(source(), "PG_VERSION"), "18");
  await expect(withSqliteUpgradeClone(options(), async () => {})).rejects.toThrow("changed");
  acquirePgliteLock(source())();
});

test("rejects foreign links and insufficient free bytes before opening a clone", async () => {
  expect(() => requireCloneCapacity(11, 10)).toThrow("12");
  requireCloneCapacity(12, 10);
  await mkdir(source());
  await symlink(home, join(source(), "PG_VERSION"), "dir");
  await expect(withSqliteUpgradeClone(options(), async () => {})).rejects.toThrow("link");
  expect(await readdir(home)).not.toContain("upgrade");
});

test("an unsupported home cannot be silently retired and replaced with an empty import", async () => {
  await mkdir(source());
  await writeFile(join(source(), "PG_VERSION"), "17");
  await writeFile(join(source(), ".pstdio-engine.json"), JSON.stringify({ engine: "other", baseline: "0.49" }));
  await expect(withSqliteUpgradeClone(options(), async () => {})).rejects.toThrow("Unsupported");
  expect(await readdir(source())).toContain("PG_VERSION");
});

test("a broken completion marker prevents resuming without overwriting progress", async () => {
  await mkdir(source());
  await writeFile(join(source(), "PG_VERSION"), "17");
  await markCurrentBaseline(source());
  await withSqliteUpgradeClone(options(), async ({ work }) => writeFile(join(work, "cursor"), "saved"));
  await writeFile(join(backup(), "done"), "partial");
  await expect(withSqliteUpgradeClone(options(), async () => {})).rejects.toThrow("changed");
  expect(await readFile(join(backup(), "work", "cursor"), "utf8")).toBe("saved");
});

test("a restart refuses changed upgrade identities and never switches to another backup", async () => {
  await mkdir(source());
  await writeFile(join(source(), "PG_VERSION"), "17");
  await markCurrentBaseline(source());
  const input = { home, release: "0.53.0" };
  const first = await withSqliteUpgradeClone(input, async ({ startedAt, work }) => {
    await writeFile(join(work, "cursor"), "keep");
    return startedAt;
  });
  const resume = (override: { release?: string; startedAt?: number } = {}) =>
    withSqliteUpgradeClone({ ...input, ...override }, async ({ work }) => readFile(join(work, "cursor"), "utf8"));
  await expect(resume({ release: "0.54.0" })).rejects.toThrow("identity");
  await expect(resume({ startedAt: first + 1 })).rejects.toThrow("identity");
  const marker = join(home, "upgrade/start.json");
  const saved = await readFile(marker, "utf8");
  await writeFile(marker, "{");
  await expect(resume()).rejects.toThrow("identity");
  await writeFile(marker, JSON.stringify({ ...JSON.parse(saved), startedAt: first + 1 }));
  await expect(resume()).rejects.toThrow("identity");
  await rm(marker);
  await writeFile(join(home, "upgrade/plan.json"), "{}");
  await expect(resume()).rejects.toThrow("identity");
  await writeFile(join(home, "other"), saved);
  await symlink(join(home, "other"), marker);
  await expect(resume()).rejects.toThrow("identity");
  await rm(marker);
  await writeFile(marker, saved);
  expect(await resume()).toBe("keep");
  expect(await readdir(join(home, "backups"))).toEqual([`sqlite-upgrade-${first}`]);
});

test("the upgrade refuses orphaned or linked mirror evidence before opening a clone", async () => {
  await mkdir(source());
  await writeFile(join(source(), "PG_VERSION"), "17");
  await markCurrentBaseline(source());
  const folder = `${source()}-migration-exports`;
  await mkdir(folder);
  const archive = join(folder, "artifact_file_projection_roots.jsonl");
  const proof = `${archive}.admission.json`;
  const clone = () => withSqliteUpgradeClone(options(), async () => {});
  await writeFile(proof, "{}");
  await expect(clone()).rejects.toThrow("mirror");
  await symlink(proof, archive);
  await expect(clone()).rejects.toThrow("mirror");
  await rm(archive);
  await writeFile(archive, "");
  await rm(proof);
  await symlink(archive, proof);
  await expect(clone()).rejects.toThrow("mirror");
  expect(await readdir(home)).not.toContain("upgrade");
});
