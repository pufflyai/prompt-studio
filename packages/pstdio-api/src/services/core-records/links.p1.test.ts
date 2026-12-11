import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { createAppRecordsServices } from "../records/service";

const fixture = () => {
  const home = mkdtempSync(join(tmpdir(), "core-links-"));
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  local.projects.create({ id: "q", name: "Other" });
  const input = { home, storageRoot: join(home, "storage"), deviceId: "device-a", local };
  let services = createAppRecordsServices(input);
  return {
    get records() {
      return services.records;
    },
    get links() {
      return services.core.links;
    },
    createFile(id: string) {
      const path = join(home, id);
      writeFileSync(path, "checkpoint");
      local.files.insert({
        id,
        project_id: "p",
        file_name: id,
        file_kind: "session_messages",
        storage_path: path,
        size_bytes: 10,
      });
    },
    async restart() {
      await services.records.close();
      services = createAppRecordsServices(input);
    },
    async close() {
      await services.records.close();
      connection.close();
      rmSync(home, { recursive: true, force: true });
    },
  };
};
const owner = { projectId: "p", ownerId: "example.a" };
const session = { type: "session", id: "s1", projectId: "p", extensionId: "pstdio" };
const ticket = { type: "ticket", id: "one", projectId: "p", extensionId: "example.a" };

test("shared local anchors preserve orientation, incoming refs and restart persistence without a local target row", async () => {
  const f = fixture();
  try {
    await f.records.registerKinds({ ...owner, kinds: { record: { refs: "links" } } });
    await f.records.forOwner(owner).commit({
      operationId: "create",
      edits: [
        {
          id: "one",
          kind: "record",
          replace: {
            links: {
              "context:session:s1": { localTarget: { type: "session", id: "s1" }, fromItem: true, item: ticket },
            },
          },
        },
      ],
    });
    expect(await f.links.readAnchors("session", "p", "s1")).toEqual([]);
    expect(await f.links.readAnchors("session", "p", "s1", { includeIncoming: true })).toEqual([
      { ...ticket, role: "context" },
    ]);
    expect(await f.links.add(session, [ticket])).toEqual([{ source: session, target: { ...ticket, role: "context" } }]);
    expect(await f.links.readAnchors("session", "p", "s1")).toEqual([{ ...ticket, role: "context" }]);
    expect((await f.links.relatedLocalIds("session", "p", ticket, { limit: 1 })).ids).toEqual(["s1"]);
    expect((await f.links.relatedLocalIds("session", "p", ticket, { limit: 1, direction: "incoming" })).ids).toEqual([
      "s1",
    ]);
    expect(await f.links.remove(session, [ticket])).toHaveLength(1);
    expect(await f.links.readAnchors("session", "p", "s1")).toEqual([]);
    expect((await f.links.relatedLocalIds("session", "p", ticket, { limit: 1 })).ids).toEqual([]);
    expect((await f.links.relatedLocalIds("session", "p", ticket, { limit: 1, direction: "incoming" })).ids).toEqual([
      "s1",
    ]);
    expect(await f.records.forOwner(owner).refs("one", { dir: "out" })).toEqual([
      { src: "one", role: "context", dst: "session:s1" },
    ]);
    await f.restart();
    expect(await f.links.readAnchors("session", "p", "s1", { includeIncoming: true })).toEqual([
      { ...ticket, role: "context" },
    ]);
    expect(await f.links.removeResource(session)).toEqual([
      { source: ticket, target: { ...session, role: "context" } },
    ]);
    expect(await f.links.readAnchors("session", "p", "s1", { includeIncoming: true })).toEqual([]);
    expect(await f.links.removeResource(session)).toEqual([]);
  } finally {
    await f.close();
  }
});

test("related local IDs page by indexed owner-qualified item refs and reject foreign cursors", async () => {
  const f = fixture();
  try {
    for (const ownerId of ["example.a", "example.b"]) {
      await f.records.registerKinds({ projectId: "p", ownerId, kinds: { record: { refs: "links" } } });
      await f.records
        .forOwner({ projectId: "p", ownerId })
        .commit({ operationId: "create", edits: [{ id: "one", kind: "record", replace: {} }] });
    }
    for (const id of ["s1", "s2", "s3"]) await f.links.add({ ...session, id }, [ticket]);
    await f.links.add({ ...session, id: "other-owner" }, [{ ...ticket, extensionId: "example.b" }]);
    const seen: string[] = [];
    let after: string | undefined;
    do {
      const page = await f.links.relatedLocalIds("session", "p", ticket, { limit: 1, after });
      seen.push(...page.ids);
      after = page.next ?? undefined;
    } while (after);
    expect(seen).toEqual(["s1", "s2", "s3"]);
    const first = await f.links.relatedLocalIds("session", "p", ticket, { limit: 1 });
    await expect(
      f.links.relatedLocalIds(
        "session",
        "p",
        { ...ticket, extensionId: "example.b" },
        { limit: 1, after: first.next! },
      ),
    ).rejects.toThrow("another query");
    await expect(f.links.add(session, [{ ...ticket, projectId: "q" }])).rejects.toThrow("another project");
    await expect(f.links.add(session, [{ ...ticket, id: "missing" }])).rejects.toThrow("not found");
    expect(await f.links.remove({ ...session, id: "s2" }, [ticket])).toHaveLength(1);
    expect((await f.links.relatedLocalIds("session", "p", ticket, { limit: 100 })).ids).toEqual(["s1", "s3"]);
    expect(
      (await f.links.relatedLocalIds("session", "p", { ...ticket, extensionId: "example.b" }, { limit: 100 })).ids,
    ).toEqual(["other-owner"]);
  } finally {
    await f.close();
  }
});

test("host anchor edits participate in local conditional overlap and file refs use indexed external identities", async () => {
  const f = fixture();
  try {
    await f.records.registerKinds({ ...owner, kinds: { record: { refs: "links" } } });
    const records = f.records.forOwner(owner);
    await records.commit({
      operationId: "create",
      edits: [{ id: "one", kind: "record", replace: { title: "Before" } }],
    });
    const before = (await records.get("one"))!;
    await f.links.add(session, [ticket]);
    expect(
      (
        await records.commit({
          operationId: "stale",
          observed: before.at,
          conditional: true,
          edits: [{ id: "one", kind: "record", replace: { title: "After" } }],
        })
      ).state,
    ).toBe("refused");
    f.createFile("f1");
    await records.commit({
      operationId: "file",
      edits: [
        {
          id: "one",
          kind: "record",
          set: { "/links/source:file:f1": { localTarget: { type: "file", id: "f1" }, fromItem: true } },
        },
      ],
    });
    expect(await f.links.hasFileReferences("p", "f1")).toBe(true);
    expect(await f.links.hasFileReferences("q", "f1")).toBe(false);
    await records.commit({
      operationId: "remove-file",
      edits: [{ id: "one", kind: "record", unset: ["/links/source:file:f1"] }],
    });
    expect(await f.links.hasFileReferences("p", "f1")).toBe(false);
  } finally {
    await f.close();
  }
});

test("explicit extension-resource cleanup clears both item directions using resource metadata without deleting records", async () => {
  const f = fixture();
  try {
    await f.records.registerKinds({ ...owner, kinds: { record: { refs: "links" } } });
    const first = { ...ticket, id: "first" };
    const middle = { ...ticket, id: "middle", type: "session" };
    const last = { ...ticket, id: "last" };
    const records = f.records.forOwner(owner);
    await records.commit({
      operationId: "create",
      edits: [
        {
          id: first.id,
          kind: "record",
          replace: { title: "First", links: { "context:middle": { item: first, target: middle } } },
        },
        {
          id: middle.id,
          kind: "record",
          replace: { title: "Middle", links: { "result:last": { item: middle, target: last } } },
        },
        { id: last.id, kind: "record", replace: { title: "Last" } },
      ],
    });
    expect(await f.links.removeResource(middle)).toEqual([
      { source: first, target: { ...middle, role: "context" } },
      { source: middle, target: { ...last, role: "result" } },
    ]);
    expect(await records.refs(first.id, { dir: "out" })).toEqual([]);
    expect(await records.refs(middle.id, { dir: "out" })).toEqual([]);
    expect((await records.get(middle.id))?.value.title).toBe("Middle");
  } finally {
    await f.close();
  }
});
