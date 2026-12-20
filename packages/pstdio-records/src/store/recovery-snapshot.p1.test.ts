import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalOrderer, Replica } from "../engine/replica";
import { captureRecoverySnapshot } from "./recovery-snapshot";
import { openStore } from "./store";

const schema = { "notes/note": { text: ["/body"] } };
const fixture = async (run: (author: Replica, dir: string) => Promise<void>) => {
  const root = mkdtempSync(join(tmpdir(), "snapshot-"));
  const dir = join(root, "backup");
  mkdirSync(dir);
  const store = openStore({ path: join(root, "project.db"), schema });
  const author = new Replica({ store, device: "device", schema });
  try {
    await run(author, dir);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
};
const capturedAt = "2026-11-18T12:23:00.000Z";
test("a recovery snapshot keeps the exact committed and pending text after the live files change", () =>
  fixture(async (author, dir) => {
    const { store } = author;
    const body = "ね".repeat(500000);
    author.orderer = new LocalOrderer();
    const first = author.saveValue("notes:1", "notes/note", { body })!;
    await store.durable();
    author.orderer = null;
    const pending = author.saveValue("notes:1", "notes/note", { body: `${body}!` })!;
    const path = await captureRecoverySnapshot(store, dir, capturedAt);
    expect(store.idx.db.query("SELECT * FROM meta WHERE k='recovery.capture'").get()).toBeNull();
    author.applyBatches([{ device: "device", counter: 2, seq: 2, saves: [pending] }]);
    author.orderer = new LocalOrderer();
    author.saveValue("notes:1", "notes/note", { body: "changed" });
    await store.durable();
    store.checkpoint();
    rmSync(`${store.path}.documents`, { recursive: true });
    await expect(captureRecoverySnapshot(store, dir, capturedAt)).rejects.toThrow();
    const backup = openStore({ path, schema });
    try {
      expect(backup.idx.db.query("SELECT v FROM meta WHERE k='recovery.capture'").get()).toEqual({ v: capturedAt });
      expect(backup.get("notes:1")?.canon?.body === body).toBe(true);
      expect(backup.get("notes:1")?.val.body === `${body}!`).toBe(true);
      expect(backup.pending()[0]?.save).toEqual(pending);
      expect(backup.outcome(first.id)).toEqual(store.outcome(first.id));
    } finally {
      backup.close();
    }
  }));
test("a corrupt referenced document cannot publish a recovery point", () =>
  fixture(async (author, dir) => {
    author.saveValue("notes:1", "notes/note", { body: "draft" });
    const root = `${author.store.path}.documents`;
    writeFileSync(join(root, readdirSync(root)[0]!), "broken");
    await expect(captureRecoverySnapshot(author.store, dir, capturedAt)).rejects.toThrow("verification");
    expect(readdirSync(dir)).toEqual([]);
  }));
test("live replacement and checkpoint cannot reclaim a captured graph mid-backup", () =>
  fixture(async (author, dir) => {
    author.orderer = new LocalOrderer();
    const { store } = author;
    author.saveValue("notes:1", "notes/note", { body: "initial" });
    await store.durable();
    const capture = captureRecoverySnapshot(store, dir, capturedAt);
    await Promise.resolve();
    author.saveValue("notes:1", "notes/note", { body: "changed" });
    store.checkpoint();
    const path = await capture;
    store.checkpoint();
    const backup = openStore({ path, schema });
    try {
      expect(backup.get("notes:1")?.val.body).toBe("initial");
      expect(store.get("notes:1")?.val.body).toBe("changed");
    } finally {
      backup.close();
    }
  }));
