import { expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "pstdio-db";
import {
  createSqliteCoreServices,
  createSqliteExtensionSettingsAppService,
  openSqliteDatabase,
} from "pstdio-db/sqlite";
import { openStore } from "pstdio-records";
import { createAppRecordsServices } from "../records/service";
import { stageSqlitePreferences } from "./preferences";

const owner = { managerOrigin: "https://manager.example", accountId: "a" };
const fixture = async (home: string) => {
  const source = await createDb({ path: join(home, "pstdio.db") });
  try {
    await source.pglite.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now());
      INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
       VALUES ('ref','notes','example.notes','Notes','local_path','/notes',now(),now());
      INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at)
       VALUES ('p','ref',true,now(),now());
      INSERT INTO preferences(scope,scope_id,extension_id,key,sync,value,project_id,updated_at)
       SELECT 'project','p','example.notes','row:'||n,'team',jsonb_build_object('rank',n),'p',now()
       FROM generate_series(1,1001) n;
      INSERT INTO preferences(scope,scope_id,extension_id,key,sync,value,project_id,updated_at) VALUES
       ('global','ref','example.notes','setting:device','personal','{"value":"local","created_at":"then"}',NULL,now()),
       ('project','project-extension:["p","ref"]','example.notes','setting:color','team','{"value":"blue","created_at":"then"}','p',now()),
       ('project','p','example.notes','private','personal','"mine"','p',now());
    `);
  } finally {
    await source.close();
  }
  return { home, startedAt: 123, release: "0.53.0", privateOwner: owner };
};

test("a resumed import preserves team, private and device settings at their runtime addresses", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-preferences-"));
  try {
    const input = await fixture(home);
    const staged = join(home, "upgrade", "staged");
    await expect(
      stageSqlitePreferences(input, ({ copied }) => {
        if (copied === 1000) throw new Error("interrupted");
      }),
    ).rejects.toThrow("interrupted");
    const result = await stageSqlitePreferences(input);
    expect(result.preferences).toEqual({ team: 1002, personal: 1 });
    const resume = await stageSqlitePreferences(input, () => {
      throw new Error("unexpected rewrite");
    });
    expect(resume.writes).toBe(0);
    expect(resume.preferencePagesWritten).toBe(0);
    expect(resume.preferences).toEqual(result.preferences);
    await expect(stageSqlitePreferences({ ...input, privateOwner: { ...owner, accountId: "b" } })).rejects.toThrow(
      "owner",
    );
    expect(await readdir(home)).not.toContain("app.db");
    const path = join(staged, "records", "p", "project.db");
    const shared = openStore({ path, schema: {} });
    try {
      expect(shared.count("core/preference")).toBe(1002);
      expect(shared.pending()).toEqual([]);
      expect(shared.meta().joined).toBe(false);
      expect(shared.query({ kind: "core/preference", where: { key: "private" }, limit: 1 }).rows).toEqual([]);
    } finally {
      shared.close();
    }
    const connection = openSqliteDatabase({ home: staged, experimental: true });
    const local = createSqliteCoreServices(connection.db);
    let account = owner;
    const manager = createAppRecordsServices({
      home: staged,
      storageRoot: join(staged, "storage"),
      deviceId: "local",
      local,
      privateOwner: async () => ({ owner: account, signal: new AbortController().signal }),
    });
    try {
      const settings = createSqliteExtensionSettingsAppService(connection.db, manager.core.preferences);
      expect(
        await settings.getValue({
          owner_type: "installed_extension",
          owner_id: "ref",
          extension_id: "example.notes",
          key: "device",
        }),
      ).toMatchObject({ value_json: "local", created_at: "then" });
      expect(
        await settings.getValue({
          owner_type: "extension_instance",
          owner_id: 'project-extension:["p","ref"]',
          extension_id: "example.notes",
          key: "color",
        }),
      ).toMatchObject({ value_json: "blue", created_at: "then" });
      const key = { scope: "project", scopeId: "p", extensionId: "example.notes", key: "private" };
      expect(await manager.core.preferences.get(key)).toMatchObject({ value: "mine", sync: "personal" });
      account = { ...owner, accountId: "b" };
      expect(await manager.core.preferences.get(key)).toBeNull();
      expect(await manager.core.preferences.get({ ...key, key: "row:1001" })).toMatchObject({
        value: { rank: 1001 },
        sync: "team",
      });
    } finally {
      await manager.records.close();
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("changed sources retire empty preference groups and corrupted staged values stop an unchanged resume", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-changed-preferences-"));
  try {
    const input = await fixture(home);
    await expect(stageSqlitePreferences({ ...input, privateOwner: undefined })).rejects.toThrow("private owner");
    await stageSqlitePreferences(input);
    const project = join(home, "upgrade", "staged", "records", "p");
    const path = join(project, "project.db");
    const staged = openStore({ path, schema: {} });
    try {
      const row = staged.query({ kind: "core/preference", limit: 1 }).rows[0]!;
      const record = staged.get(row.id)!;
      staged.commit({ puts: [{ ...record, val: { ...record.val, value: "damaged" } }] });
      await staged.durable();
    } finally {
      staged.close();
    }
    await expect(stageSqlitePreferences(input)).rejects.toThrow("verification failed");
    const clone = await createDb({ path: join(home, "backups", "sqlite-upgrade-123", "work", "pstdio.db") });
    try {
      await clone.pglite.exec(
        "DELETE FROM preferences WHERE sync='team'; UPDATE preferences SET value='false' WHERE key='private'",
      );
    } finally {
      await clone.close();
    }
    const retry = await stageSqlitePreferences(input);
    expect(retry.preferences).toEqual({ team: 0, personal: 1 });
    const empty = openStore({ path, schema: {} });
    try {
      expect(empty.count()).toBe(0);
    } finally {
      empty.close();
    }
    const file = (await readdir(project)).find((name) => name.startsWith("private-") && name.endsWith(".db"))!;
    const personal = openStore({ path: join(project, file), schema: {} });
    try {
      expect(personal.query({ kind: "core/preference", limit: 1 }).rows[0]!.val.value).toBe(false);
    } finally {
      personal.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("two installed sources cannot silently overwrite one project preference", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-preference-collision-"));
  try {
    const input = await fixture(home);
    const source = await createDb({ path: join(home, "pstdio.db") });
    try {
      await source.pglite.exec(`
      INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
       VALUES ('other','notes-2','example.notes','Notes','local_path','/notes-2',now(),now());
      INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at)
       VALUES ('p','other',false,now(),now());
      INSERT INTO preferences(scope,scope_id,extension_id,key,sync,value,project_id,updated_at)
       VALUES ('project','project-extension:["p","other"]','example.notes','setting:color','team','{"value":"red","created_at":"then"}','p',now());
      `);
    } finally {
      await source.close();
    }
    await expect(stageSqlitePreferences(input)).rejects.toThrow("collide");
    expect(await readdir(home)).not.toContain("app.db");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("losing the migration manifest cannot reassign existing private rows to the next login", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-preference-binding-"));
  try {
    const input = await fixture(home);
    await stageSqlitePreferences(input);
    const staged = join(home, "upgrade", "staged");
    const connection = openSqliteDatabase({ home: staged, experimental: true });
    try {
      connection.sqlite.run("DELETE FROM meta WHERE key='upgrade.preference-spaces'");
    } finally {
      connection.close();
    }
    const project = join(staged, "records", "p");
    const before = await readdir(project);
    await expect(stageSqlitePreferences({ ...input, privateOwner: { ...owner, accountId: "b" } })).rejects.toThrow(
      "manifest",
    );
    expect(await readdir(project)).toEqual(before);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
