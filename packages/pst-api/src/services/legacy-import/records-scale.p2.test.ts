import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectCollectionItemId } from "@pstdio/sdk/data";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { scaleRow } from "pst-db/test-fixtures";
import { createSyncSpace } from "pst-sync/encryption";
import { createFileConnectionSecretStore } from "../../features/extensions/connection-secret-store";
import { createConnectionSecretStore } from "../../features/extensions/default-connection-secret-store";
import { testKeychain } from "../../features/extensions/keychain.fixture";
import { historyOwnerKey } from "../core-records/history/identity";
import { privateFile } from "../records/space-file";
import { convertSqliteHome, stageSqliteRecords } from "./preferences";
import { address, owner, project } from "./records.fixture";
import { credentialRef, credentialValue, documentKey, largeText, seedMixed } from "./records-scale.fixture";
import { openPreferenceStage } from "./relay-verification";

const verifyConvertedCredential = async (home: string, ref: string, secret: string) => {
  const staged = openSqliteDatabase({ home, experimental: true });
  try {
    const { credentials } = createSqliteCoreServices(staged.db);
    const storageRoot = join(home, "storage");
    const file = createFileConnectionSecretStore(storageRoot);
    const { api, writes } = testKeychain();
    const input = { storageRoot, experimental: true, provider: api, env: {}, isReferenced: credentials.isReferenced };
    expect(credentials.isReferenced(ref)).toBe(true);
    expect(await file.get(ref)).toBe(secret);
    const store = await createConnectionSecretStore(input);
    expect(await store.status?.()).toEqual({ mode: "keychain" });
    expect(writes.filter((w) => w.name.includes(`${ref}#`)).length).toBeGreaterThan(1);
    expect(await file.get(ref)).toBeNull();
    expect(await store.get(ref)).toBe(secret);
    const reopened = await createConnectionSecretStore(input);
    expect(await reopened.get(ref)).toBe(secret);
  } finally {
    staged.close();
  }
};

const fingerprint = (home: string, count: number, staged = join(home, "upgrade/staged")) => {
  const hash = createHash("sha256");
  for (const file of ["project.db", privateFile(historyOwnerKey(project))]) {
    const store = openPreferenceStage(staged, "p", file);
    try {
      if (file === "project.db") {
        expect(store.count("example.notes/invoice")).toBe(count * 0.99);
        for (const i of [1, count - 1]) {
          const row = scaleRow(i);
          expect(store.get(`${owner}:${projectCollectionItemId("p", "invoice", row.id)}`)?.val).toEqual(row);
        }
        expect(store.get(address)?.val).toEqual({ title: "new", body: "shared local" });
        expect(store.get(`${owner}:document:${documentKey}`)?.val.text).toBe(largeText);
        expect(store.count("core/preference")).toBe(1);
        expect(store.count("core/resource-number")).toBe(1);
        expect(store.count("example.notes/saved-view")).toBe(2);
        expect(store.count("pstdio.skill-browser/skill")).toBe(1);
        expect(store.pending().map((p) => p.save.id)).toEqual(["unsent", "tasks"]);
      } else {
        expect(store.pending()).toHaveLength(1);
      }
      for (const row of store.idx.db.query("SELECT * FROM items ORDER BY id").iterate())
        hash.update(JSON.stringify(row));
      hash.update(JSON.stringify(store.pending()));
    } finally {
      store.close();
    }
  }
  return hash.digest("hex");
};

const kill = async (home: string, deviceId: string, stop: number) => {
  const script = join(import.meta.dirname, "records-scale.fixture.ts");
  const child = Bun.spawn([process.execPath, script, home, deviceId, String(stop)], {
    stdout: "ignore",
    stderr: "pipe",
  });
  const errors = await new Response(child.stderr).text();
  await child.exited;
  expect(child.signalCode, errors).toBe("SIGKILL");
};

for (const count of [1000, 10000, 100000])
  test(`mixed ${count} record upgrade verifies every project and private row and resumes without rewriting`, async () => {
    const home = await mkdtemp(join(tmpdir(), "ps-mixed-upgrade-"));
    try {
      const input = await seedMixed(home, count);
      const clean = await stageSqliteRecords(input);
      expect(clean.records).toEqual({ live: count * 0.99 + 4, tombstones: count / 100, pending: 2 });
      expect(clean.privateHistory).toEqual({ items: 1, pending: 1 });
      expect(clean.history.interrupted).toEqual([{ projectId: "p", count: 1 }]);
      expect(clean.counts.credentials).toBe(1);
      const expected = fingerprint(home, count);
      if (count === 100000) {
        await rename(join(home, "upgrade"), join(home, "uninterrupted"));
        input.startedAt = 102;
        for (const stop of [25000, 50000, 75000]) await kill(home, input.deviceId, stop);
        const pages: number[] = [];
        const resumed = await stageSqliteRecords(input, ({ copied }) => pages.push(copied));
        expect(pages).toEqual([...Array.from({ length: 25 }, (_, i) => 76000 + i * 1000), 100003, 100004]);
        expect(resumed.fingerprints).toEqual(clean.fingerprints);
        expect(fingerprint(home, count)).toBe(expected);
      }
      const again = await stageSqliteRecords(input, () => {
        throw new Error("Repeated a committed page");
      });
      expect(again.writes).toBe(0);
      expect(again.preferencePagesWritten).toBe(0);
      expect(again.fingerprints).toEqual(clean.fingerprints);
      expect(fingerprint(home, count)).toBe(expected);
      const personal = await createSyncSpace({
        projectId: "p",
        spaceOwner: project.accountId,
        keys: [{ generation: 1, secret: Buffer.alloc(32, 8).toString("base64url") }],
      });
      await convertSqliteHome({ ...input, projects: [{ ...input.projects[0]!, personal }] });
      await verifyConvertedCredential(home, credentialRef, credentialValue);
      expect(fingerprint(home, count, home)).toBe(expected);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  }, 300000);
