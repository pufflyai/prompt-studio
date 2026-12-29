import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { acquireHomeLock } from "pst-db/migration";
import { openSqliteWorker } from "../../installed.fixture";
import { createDb as openLegacy } from "../connection.pglite";
import { upgradeInstalled } from "./installed-upgrade";

const asset = {
  sha256: new Bun.CryptoHasher("sha256").update("test").digest("hex"),
  byteLength: 4,
  mediaType: "text/plain",
};
const segment = (key: string) => Buffer.from(key).toString("base64url");
async function source(path: string, kind: "local" | "remote" | "document") {
  const original = await openLegacy({ path });
  try {
    await original.pglite.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES('p','Example','P',now(),now())",
    );
    await original.pglite.query("INSERT INTO owners(project_id,extension_id,joined) VALUES('p','example.records',$1)", [
      kind === "remote",
    ]);
    if (kind === "document") {
      await original.pglite.query(
        "INSERT INTO documents(owner_id,key,kind,state_sha256,state_bytes) SELECT id,'doc','shared',$1,4 FROM owners",
        [asset.sha256],
      );
    } else {
      await original.pglite.query(
        "INSERT INTO records(owner_id,record_id,deleted,revision,asset) SELECT id,'one',false,'r',$1::jsonb FROM owners",
        [JSON.stringify(asset)],
      );
    }
  } finally {
    await original.close();
  }
}
test.each(["local", "document"] as const)("the installed switch cannot publish a missing %s file", async (kind) => {
  const home = await mkdtemp(join(tmpdir(), "installed-bytes-"));
  const path = join(home, "pstdio.db");
  const storageRoot = join(home, "custom-store");
  const file = join(
    storageRoot,
    "asset-bytes",
    segment("p"),
    segment("example.records"),
    "versions",
    segment(asset.sha256),
  );
  const open = async () => {
    const c = await openSqliteWorker({
      path,
      storageRoot,
      onUnexpectedExit: (error) => {
        throw error;
      },
    });
    await c.close();
  };
  try {
    await source(path, kind);
    await rejects(open(), /ENOENT|missing|document|unavailable/i);
    expect((await stat(path)).isDirectory()).toBe(true);
    expect(existsSync(`${path}.before-sqlite`)).toBe(false);
    if (kind === "document") return;
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, "test");
    const release = acquireHomeLock(path);
    try {
      await upgradeInstalled(path, { storageRoot });
    } finally {
      release();
    }
    const candidate = join(`${path}.before-sqlite`, "candidate");
    await rename(path, candidate);
    await writeFile(file, "oops");
    await rejects(open(), /asset content mismatch/i);
    expect(existsSync(path)).toBe(false);
    expect(existsSync(candidate)).toBe(true);
    await writeFile(file, "test");
    await open();
    expect((await stat(path)).isFile()).toBe(true);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
test("a joined device can fetch an uncached remote asset after upgrading", async () => {
  const home = await mkdtemp(join(tmpdir(), "installed-relay-"));
  const path = join(home, "pstdio.db");
  try {
    await source(path, "remote");
    const c = await openSqliteWorker({
      path,
      onUnexpectedExit: (error) => {
        throw error;
      },
    });
    await c.close();
    expect((await stat(path)).isFile()).toBe(true);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
