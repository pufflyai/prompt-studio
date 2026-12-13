import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RecordKindDeclarations } from "pstdio-api-contracts/extension-kernel";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { createAppRecordsServices } from "./service";

test("kind signatures check the admitted schema without opening a space or reading records", async () => {
  const home = mkdtempSync(join(tmpdir(), "kind-signature-"));
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const { records } = createAppRecordsServices({ home, storageRoot: join(home, "storage"), local, deviceId: "device" });
  const owner = { projectId: "p", ownerId: "pstdio.planner" };
  const kinds: RecordKindDeclarations = {
    task: { text: ["/description"], refs: "links", indexes: [{ orderBy: ["position"] }] },
  };
  try {
    expect(records.kindSignature(owner, kinds)).toBeUndefined();
    expect(existsSync(join(home, "records", "p", "project.db"))).toBe(false);
    await records.registerKinds({ ...owner, kinds });
    const first = records.kindSignature(owner, kinds);
    expect(typeof first).toBe("string");
    expect(records.kindSignature(owner, kinds)).toBe(first);
    const replacement = { task: { ...kinds.task, text: ["/body"] } };
    await records.registerKinds({ ...owner, kinds: replacement });
    expect(records.kindSignature(owner, kinds)).toBeUndefined();
    expect(records.kindSignature(owner, replacement)).not.toBe(first);
    await records.closeProject("p");
    expect(records.kindSignature(owner, replacement)).toBeUndefined();
  } finally {
    await records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
