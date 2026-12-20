import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createDb,
  createExtensionResourceSequencesDBService,
  createExtensionStorageDBService,
  createResourceLinksDBService,
} from "pstdio-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { createAppRecordsServices } from "../records/service";
import { stageSqliteRecords } from "./preferences";

test("legacy links retain indexed directions, scoped IDs, presentation and roles after resume", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-links-"));
  const owner = { projectId: "p", extensionId: "example.notes" };
  const input = {
    home,
    startedAt: 129,
    release: "0.53.0",
    deviceId: "device",
    projects: [],
    declarations: [{ ...owner, kinds: { task: { refs: "/meta/links", upgrade: { prefix: "ticket:" } } } }],
  };
  const session = { projectId: "p", extensionId: "pstdio", type: "session", id: "s1", label: "Chat" };
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    const seed = async () => {
      await db.pglite.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now());
      INSERT INTO sessions(id,title,project_id,created_at,updated_at) VALUES ('s1','Chat','p',now(),now());
      INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
       VALUES ('ref','notes','example.notes','Notes','local_path','/notes',now(),now());
      INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at) VALUES ('p','ref',true,now(),now());`);
      const numbers = createExtensionResourceSequencesDBService(db.db);
      const { id } = await numbers.allocate({ ...owner, kind: "ticket", prefix: "N" });
      const ticket = { ...owner, type: "ticket", id, label: "Fix", shorthand: "N-1" };
      const storage = createExtensionStorageDBService(db.db);
      const ext = await storage.open({ owner: { workbenchId: "p", extensionId: owner.extensionId } });
      const records = ext.scopedRecords("project", "p");
      const key = records.id(`ticket:${id}`);
      const other = records.id("ticket:another");
      await records.commit({
        operationId: "create",
        edits: [
          { recordId: key, replace: { id, meta: { title: "Test" } } },
          { recordId: other, replace: { id: "another" } },
        ],
      });
      const external = await storage.open({ owner: { workbenchId: "p", extensionId: "example.other" } });
      await external.records.commit({
        operationId: "external",
        edits: [{ recordId: "another", replace: { id: "another" } }],
      });
      const links = createResourceLinksDBService(db.db);
      await links.add(ticket, [
        { ...owner, extensionId: "example.other", type: "ticket", id: "another", role: "source", label: "External" },
      ]);
      await links.add(ticket, [session, { ...owner, type: "ticket", id: "another", label: "Other", role: "source" }]);
      await links.add(session, [ticket]);
      await numbers.flush();
      await storage.flushStatistics();
      return { ticket, key, other };
    };
    const { ticket, key, other } = await seed().finally(() => db.close());
    await expect(
      stageSqliteRecords({
        ...input,
        declarations: [{ ...owner, kinds: { task: { refs: "/meta/title", upgrade: { prefix: "ticket:" } } } }],
      }),
    ).rejects.toThrow("collides");
    await expect(
      stageSqliteRecords({
        ...input,
        declarations: [{ ...owner, kinds: { task: { upgrade: { prefix: "ticket:" } } } }],
      }),
    ).rejects.toThrow("declared reference field");
    await stageSqliteRecords(input);
    await stageSqliteRecords(input);
    const staged = join(home, "upgrade/staged");
    const connection = openSqliteDatabase({ home: staged, experimental: true });
    const app = createAppRecordsServices({
      home: staged,
      storageRoot: join(staged, "storage"),
      local: createSqliteCoreServices(connection.db),
      deviceId: "device",
    });
    try {
      const links = app.core.links;
      expect(await links.readAnchors("session", "p", "s1")).toEqual([{ ...ticket, role: "context" }]);
      const api = app.records.forOwner({ projectId: "p", ownerId: owner.extensionId });
      expect(await api.refs(other, { dir: "in" })).toEqual([{ src: key, dst: other, role: "source" }]);
      expect(await api.get(key)).toMatchObject({
        value: {
          meta: {
            title: "Test",
            links: {
              "context:session:s1": {
                fromItem: true,
                fromTarget: true,
                legacy: { fromItem: { label: "Chat" }, fromTarget: { label: "Fix" } },
              },
              [`source:${other}`]: { label: "Other" },
              "source:example.other:another": { label: "External" },
            },
          },
        },
      });
      const incoming = async () =>
        app.records.referencePage({
          owner: { projectId: "p", ownerId: "core" },
          dir: "in",
          target: "example.other:another",
          source: { ownerId: owner.extensionId },
          limit: 10,
        });
      const original = (await api.get(key))!.value;
      const expected = [{ src: `example.notes:${key}`, role: "source", dst: "example.other:another" }];
      expect((await incoming()).rows).toEqual(expected);
      await api.commit({
        operationId: "rename",
        edits: [{ id: key, kind: "task", replace: { ...original, tag: "new" } }],
      });
      expect((await incoming()).rows).toEqual(expected);
      await expect(
        api.commit({ operationId: "clone-reverse", edits: [{ id: "copy", kind: "task", replace: original }] }),
      ).rejects.toThrow("cross-owner");
      const copy = structuredClone(original);
      const meta = copy.meta as { links: Record<string, unknown> };
      delete meta.links["context:session:s1"];
      await api.commit({ operationId: "copy", edits: [{ id: "copy", kind: "task", replace: copy }] });
      expect((await incoming()).rows).toEqual(expected);
      await expect(
        api.commit({ operationId: "bypass", edits: [{ id: "copy", kind: "task", set: { "/meta": copy.meta! } }] }),
      ).rejects.toThrow("cross-owner");
      expect((await incoming()).rows).toEqual(expected);
      for (const direction of ["incoming", "outgoing"] as const)
        expect((await links.relatedLocalIds("session", "p", ticket, { limit: 1, direction })).ids).toEqual(["s1"]);
      expect(await links.remove(session, [ticket])).toHaveLength(1);
      expect(await links.readAnchors("session", "p", "s1")).toEqual([]);
      expect(await links.readAnchors("session", "p", "s1", { includeIncoming: true })).toEqual([
        { ...ticket, role: "context" },
      ]);
    } finally {
      await app.records.close();
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
