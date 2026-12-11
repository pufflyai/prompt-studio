import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { openStore } from "pstdio-records";
import { createAppRecordsServices } from "./service";

test("typed external refs keep raw indexed addresses through replacement and nested owner edits", async () => {
  const home = mkdtempSync(join(tmpdir(), "records-external-refs-"));
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const input = { home, storageRoot: join(home, "storage"), deviceId: "device-a", local };
  let services = createAppRecordsServices(input);
  const owner = { projectId: "p", ownerId: "example.a" };
  const inspect = async () => {
    await services.records.close();
    const store = openStore({ path: join(home, "records", "p", "project.db"), schema: {} });
    try {
      return { raw: store.hasReference("session:one"), ordinary: store.hasReference("example.a:session:one") };
    } finally {
      store.close();
      services = createAppRecordsServices(input);
    }
  };
  try {
    await services.records.registerKinds({ ...owner, kinds: { note: { refs: "links" } } });
    await services.records.forOwner(owner).commit({
      operationId: "create",
      edits: [
        {
          id: "source",
          kind: "note",
          replace: {
            links: {
              "context:session:one": { localTarget: { type: "session", id: "one" }, fromItem: true },
              "source:session:one": true,
            },
          },
        },
      ],
    });
    expect(await inspect()).toEqual({ raw: true, ordinary: true });
    const records = services.records.forOwner(owner);
    await records.commit({
      operationId: "replace",
      edits: [{ id: "source", kind: "note", replace: { ...(await records.get("source"))!.value, title: "Changed" } }],
    });
    expect(await inspect()).toEqual({ raw: true, ordinary: true });
    await services.records
      .forOwner(owner)
      .commit({ operationId: "unset", edits: [{ id: "source", kind: "note", unset: ["/links/context:session:one"] }] });
    expect(await inspect()).toEqual({ raw: false, ordinary: true });
  } finally {
    await services.records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
