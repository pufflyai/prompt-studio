import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { link, lstat, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "pstdio-legacy-import";
import { stageSqliteCore } from "./stage-core";

const fixture = async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-upgrade-"));
  const source = await createDb({ path: join(home, "pstdio.db") });
  try {
    await source.pglite.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at)
       SELECT n::text,'title'||n,'P'||n,'2024-12-01 02:03:04.5678+02',now() FROM generate_series(1,1002) n;
      INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
       VALUES ('e','notes','example.notes','Notes','local_path','/notes',now(),now());
      INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at)
       VALUES ('1','e',false,now(),now());
      INSERT INTO files(id,project_id,file_name,file_kind,storage_path,size_bytes,created_at,updated_at)
       VALUES ('f','1','log','text','/log',4294967297,now(),now());
      INSERT INTO workspaces(id,project_id,name,workspace_shorthand,startup_log_file_id,created_at,updated_at)
       VALUES ('w','1','Main','WS-1','f',now(),now());
      INSERT INTO automation_tokens(id,name,created_by,token_prefix,token_digest,project_id,command_scopes_json,expires_at,created_at)
       VALUES ('a','runner','test','example','digest','1','[]',now(),now());
      INSERT INTO notifications(id,project_id,source,origin,title,kind,created_at,updated_at)
       VALUES ('n','1','fixture','local','Test','info',now(),now());
      INSERT INTO sessions(id,title,project_id,workspace_id,archived,params_json,created_at,updated_at)
       VALUES ('s','saved','1','w',true,'{"int":9007199254740993}',now(),now());
      INSERT INTO session_queue_entries(queue_position,session_id,revision,prompt,created_at,updated_at)
       OVERRIDING SYSTEM VALUE VALUES (13,'s','v','late message',now(),now());
      SELECT setval(pg_get_serial_sequence('session_queue_entries','queue_position'),42,true);
      INSERT INTO session_submissions(project_id,owner_id,extension_id,key,fingerprint,device_id,session_id,queue_position,status,created_at)
       VALUES ('1','owner','ext','op','sig','device','s',13,'queued',now());
      INSERT INTO credentials(id,extension_id,contribution_id,provider,auth_type,scopes,secret_ref,created_at,updated_at)
       VALUES ('cred','ext','auth','test','bearer',ARRAY['read','write'],'ref',now(),now());
      INSERT INTO preferences(scope,scope_id,extension_id,key,sync,value,project_id,updated_at)
       VALUES ('global','','','theme','personal','"dark"',NULL,now()),('device','1','','local','device','true','1',now()),
        ('project','1','','remote','team','false','1',now());
    `);
  } finally {
    await source.close();
  }
  return { home, startedAt: 91, release: "0.53.0" };
};

test("core rows survive interruption and source changes without activating the staged home", async () => {
  const input = await fixture();
  try {
    const path = join(input.home, "upgrade", "staged", "app.db");
    await expect(
      stageSqliteCore(input, ({ copied }) => {
        if (copied === 1000) throw new Error("interrupted");
      }),
    ).rejects.toThrow("interrupted");
    const partial = new Database(path);
    expect(partial.query("SELECT count(*) AS n FROM projects").get()).toEqual({ n: 1000 });
    partial.close();
    const progress: number[] = [];
    const result = await stageSqliteCore(input, ({ table, copied }) => {
      if (table === "projects") progress.push(copied);
    });
    expect(progress).toEqual([1002]);
    expect(result.counts).toEqual({
      projects: 1002,
      files: 1,
      extensions: 1,
      project_extensions: 1,
      workspaces: 1,
      sessions: 1,
      session_queue_entries: 1,
      session_submissions: 1,
      automation_tokens: 1,
      credentials: 1,
      notifications: 1,
      device_preferences: 2,
    });
    const before = (await lstat(path)).mtimeMs;
    const resumed = await stageSqliteCore(input, () => {
      throw new Error("Unchanged staging repeated a write");
    });
    expect(resumed.writes).toBe(0);
    expect(resumed.fingerprints).toEqual(result.fingerprints);
    expect((await lstat(path)).mtimeMs).toBe(before);
    const staged = new Database(path);
    expect(staged.query("SELECT size_bytes FROM files").get()).toEqual({ size_bytes: 4294967297 });
    expect(staged.query("SELECT enabled FROM project_extensions").get()).toEqual({ enabled: 0 });
    expect(staged.query("SELECT created_at FROM projects WHERE id='1'").get()).toEqual({
      created_at: "2024-12-01T00:03:04.567Z",
    });
    expect(staged.query("SELECT archived,params_json FROM sessions").get()).toEqual({
      archived: 1,
      params_json: '{"int": 9007199254740993}',
    });
    expect(staged.query("SELECT key,queue_position FROM session_submissions").get()).toEqual({
      key: "op",
      queue_position: 13,
    });
    expect(staged.query("SELECT seq FROM sqlite_sequence WHERE name='session_queue_entries'").get()).toEqual({
      seq: 42,
    });
    expect(staged.query("SELECT prompt FROM session_queue_entries").get()).toEqual({ prompt: "late message" });
    expect(staged.query("SELECT scopes,secret_ref FROM credentials").get()).toEqual({
      scopes: '["read","write"]',
      secret_ref: "ref",
    });
    expect(staged.query("SELECT key FROM device_preferences ORDER BY key").all()).toEqual([
      { key: "local" },
      { key: "theme" },
    ]);
    staged.close();
    const clone = await createDb({ path: join(input.home, "backups", "sqlite-upgrade-91", "work", "pstdio.db") });
    try {
      await clone.pglite.exec("DELETE FROM projects WHERE id='2'; UPDATE projects SET name='changed' WHERE id='1'");
    } finally {
      await clone.close();
    }
    await stageSqliteCore(input);
    const repaired = new Database(path);
    expect(repaired.query("SELECT name FROM projects WHERE id IN ('1','2')").all()).toEqual([{ name: "changed" }]);
    expect(repaired.query("SELECT count(*) AS n FROM sessions").get()).toEqual({ n: 1 });
    repaired.run("UPDATE sessions SET title='damaged'");
    repaired.close();
    await expect(stageSqliteCore(input)).rejects.toThrow("verification failed for sessions");
    const unknown = new Database(path);
    unknown.run("DELETE FROM meta WHERE key='upgrade.core.sessions'");
    unknown.close();
    await expect(stageSqliteCore(input)).rejects.toThrow("Unrecognized SQLite upgrade data");
    await link(path, join(input.home, "foreign.db"));
    await expect(stageSqliteCore(input)).rejects.toThrow("Invalid SQLite staging directory");
    expect(await lstat(join(input.home, "app.db")).catch(() => null)).toBeNull();
    expect(await lstat(join(input.home, ".pstdio-sqlite-home-v1")).catch(() => null)).toBeNull();
  } finally {
    await rm(input.home, { recursive: true, force: true });
  }
}, 30000);
