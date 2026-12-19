import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { createAppRecordsServices } from "../records/service";

test("shared project information preserves independent fields and reopens from core items", async () => {
  const home = mkdtempSync(join(tmpdir(), "core-project-"));
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Device registry name" });
  const input = { home, storageRoot: join(home, "storage"), deviceId: "device-a", local };
  let services = createAppRecordsServices(input);
  try {
    expect(await services.core.projectInfo.read("p")).toEqual({ name: undefined, gitRemote: undefined });
    await services.core.projectInfo.write("p", { name: "Shared name", gitRemote: "https://example.test/a" });
    await services.core.projectInfo.write("p", { composition: '{"layout":"board"}' });
    expect(local.projects.get("p")?.name).toBe("Device registry name");
    await services.records.close();
    services = createAppRecordsServices(input);
    expect(await services.core.projectInfo.read("p")).toEqual({
      name: "Shared name",
      gitRemote: "https://example.test/a",
      composition: '{"layout":"board"}',
    });
    expect((await services.records.forOwner({ projectId: "p", ownerId: "core" }).get("project"))?.kind).toBe("project");
  } finally {
    await services.records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
