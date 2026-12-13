import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { createAppRecordsServices } from "../records/service";

test("an async descendant of a completed preference admission queues behind the current owner", async () => {
  const home = mkdtempSync(join(tmpdir(), "preference-admission-"));
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const { records, core } = createAppRecordsServices({
    home,
    storageRoot: join(home, "storage"),
    local: createSqliteCoreServices(connection.db),
    deviceId: "device",
  });
  const releaseChild = Promise.withResolvers<void>();
  const releaseWriter = Promise.withResolvers<void>();
  const writerEntered = Promise.withResolvers<void>();
  let child: Promise<void> | undefined;
  let writing: Promise<void> | undefined;
  let childEntered = false;
  try {
    await core.preferences.withOwnerAdmission("example.a", async () => {
      child = (async () => {
        await releaseChild.promise;
        await core.preferences.withOwnerAdmission("example.a", async () => {
          childEntered = true;
        });
      })();
    });
    writing = core.preferences.withOwnerAdmission("example.a", async () => {
      writerEntered.resolve();
      await releaseWriter.promise;
    });
    await writerEntered.promise;
    releaseChild.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(childEntered).toBe(false);
    releaseWriter.resolve();
    await writing;
    await child;
    expect(childEntered).toBe(true);
  } finally {
    releaseChild.resolve();
    releaseWriter.resolve();
    await Promise.allSettled([writing, child]);
    await records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
