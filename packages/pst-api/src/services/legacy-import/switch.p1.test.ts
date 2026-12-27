import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { removeUpgradeHome } from "pst-db/test-fixtures";
import { openStore } from "pstdio-records";
import { createFileConnectionSecretStore } from "../../features/extensions/connection-secret-store";
import { convertSqliteHome } from "./preferences";
import { address, fixture } from "./records.fixture";
import { interruptLocalUpgrade, switchInput } from "./switch.fixture";

const temporary = async (run: (home: string) => Promise<void>, size?: number) => {
  const home = await mkdtemp(join(tmpdir(), "ps-switch-"));
  try {
    await fixture(home, false, false, size);
    await run(home);
  } finally {
    await removeUpgradeHome(home);
  }
};
const digest = async (file: string) =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
test(
  "a verified switch resumes every rename after process death and leaves the original database recoverable",
  () =>
    temporary(async (home) => {
      const input = switchInput(home);
      const legacy = join(home, "pstdio.db");
      const original = await digest(join(legacy, "global/pg_control"));
      const docs = join(home, "pstdio.db-documents");
      await mkdir(docs, { recursive: true });
      await writeFile(join(docs, "probe"), "original document");
      const started = Date.now();
      await interruptLocalUpgrade(home, "copying");
      const backups = join(home, "backups");
      const names = (await readdir(backups)).filter((name) => name.startsWith("sqlite-upgrade-"));
      expect(names).toHaveLength(1);
      const backup = join(backups, names[0]!);
      const startedAt = Number(names[0]!.slice("sqlite-upgrade-".length));
      expect(startedAt).toBeGreaterThanOrEqual(started);
      expect(startedAt).toBeLessThanOrEqual(Date.now());
      await interruptLocalUpgrade(home, "verified");
      expect(await digest(join(legacy, "global/pg_control"))).toBe(original);
      expect(existsSync(join(home, "app.db"))).toBe(false);
      for (const phase of [
        "committed",
        "moved-database",
        "backed-up",
        "installed-core",
        "installed-records",
        "cleaned",
      ] as const) {
        await interruptLocalUpgrade(home, phase);
        if (phase === "moved-database") {
          expect(existsSync(legacy)).toBe(false);
          expect(await readFile(join(docs, "probe"), "utf8")).toBe("original document");
        }
        await expect(createDb({ path: legacy })).rejects.toThrow("SQLite");
        expect(() => openSqliteDatabase({ home, experimental: true })).toThrow();
      }
      await convertSqliteHome(input);
      await convertSqliteHome(input);
      expect(existsSync(legacy)).toBe(false);
      expect(existsSync(join(backup, "work"))).toBe(false);
      expect((await readdir(backups)).filter((name) => name.startsWith("sqlite-upgrade-"))).toEqual(names);
      await expect(convertSqliteHome({ ...input, startedAt: startedAt + 1 })).rejects.toThrow("identity");
      await expect(convertSqliteHome({ ...input, release: "another" })).rejects.toThrow("identity");
      expect(await readFile(join(backup, "pstdio.db-documents/probe"), "utf8")).toBe("original document");
      expect(await digest(join(backup, "pstdio.db/global/pg_control"))).toBe(original);
      expect(await readFile(join(backup, "README.md"), "utf8")).toContain("since-upgrade.jsonl");
      expect(await Bun.file(join(home, ".pstdio-engine.json")).json()).toMatchObject({
        engine: "sqlite",
        baseline: "0.50",
      });
      const db = openSqliteDatabase({ home, experimental: true });
      try {
        const local = createSqliteCoreServices(db.db);
        expect(local.meta.get("converted")).toBe(true);
        expect(local.meta.get("upgrade.convertedAt")).toBeNumber();
        expect(local.projects.page(undefined, 1)[0]?.id).toBe("p");
        const store = openStore({
          path: join(home, "records/p/project.db"),
          schema: { "example.notes/note": { text: ["/body"] } },
        });
        try {
          expect(store.get(address)?.val.body).toBe("shared local");
          expect(store.pending()).toHaveLength(0);
        } finally {
          store.close();
        }
      } finally {
        db.close();
      }
      await expect(createDb({ path: legacy })).rejects.toThrow("SQLite");
      // Exercise an actual rollback without modifying the only backup.
      const restored = join(home, "restored");
      await mkdir(restored);

      await cp(join(backup, "pstdio.db"), join(restored, "pstdio.db"), { recursive: true });
      const source = await createDb({ path: join(restored, "pstdio.db") });
      try {
        expect((await source.pglite.query("SELECT id FROM projects")).rows).toEqual([{ id: "p" }]);
      } finally {
        await source.close();
      }
    }),
  60000,
);
test(
  "a verified switch refuses a preexisting SQLite destination before committing",
  () =>
    temporary(async (home) => {
      const records = join(home, "records");
      await mkdir(records);
      await writeFile(join(records, "preserve"), "original");
      await expect(convertSqliteHome(switchInput(home))).rejects.toThrow();
      expect(await readFile(join(records, "preserve"), "utf8")).toBe("original");
      const original = await createDb({ path: join(home, "pstdio.db") });
      await original.close();
    }),
  30000,
);
test(
  "a committed switch rejects substituted records and resumes after repair",
  () =>
    temporary(async (home) => {
      await interruptLocalUpgrade(home, "installed-core");
      const records = join(home, "upgrade/staged/records");
      const file = join(records, "p/project.db");
      const bytes = await readFile(file);
      await writeFile(file, "damaged");
      await expect(convertSqliteHome(switchInput(home))).rejects.toThrow("changed");
      await writeFile(file, bytes);
      await rename(records, `${records}-saved`);
      await symlink(`${records}-saved`, records);
      await expect(convertSqliteHome(switchInput(home))).rejects.toThrow();
      await rm(records);
      await rename(`${records}-saved`, records);
      await convertSqliteHome(switchInput(home));
      openSqliteDatabase({ home, experimental: true }).close();
      const engine = join(home, ".pstdio-engine.json");
      const saved = await readFile(engine);
      await writeFile(engine, "{}");
      expect(() => openSqliteDatabase({ home, experimental: true })).toThrow("engine");
      await writeFile(engine, saved);
      await rename(join(home, "app.db"), join(home, "missing"));
      expect(() => openSqliteDatabase({ home, experimental: true })).toThrow();
      expect(existsSync(join(home, "app.db"))).toBe(false);
    }),
  60000,
);

test(
  "an unknown project database cannot be promoted alongside verified records",
  () =>
    temporary(async (home) => {
      const input = switchInput(home);
      await interruptLocalUpgrade(home, "verified");
      const unverified = join(home, "upgrade/staged/records/unknown");
      await mkdir(unverified);
      await writeFile(join(unverified, "project.db"), "other");
      await expect(convertSqliteHome(input)).rejects.toThrow("Unexpected");
      expect(existsSync(join(home, "pstdio.db.lock/sqlite-upgrade.json"))).toBe(false);
    }),
  30000,
);

test(
  "referenced file credentials must be readable before committing a switch",
  () =>
    temporary(async (home) => {
      const input = switchInput(home);
      const files = createFileConnectionSecretStore(join(home, "storage"));
      const secret = "🦊東京".repeat(900);
      const ref = await files.set(secret);
      const original = await createDb({ path: join(home, "pstdio.db") });
      try {
        await original.pglite.query(
          `INSERT INTO credentials(id,extension_id,contribution_id,provider,auth_type,scopes,secret_ref,created_at,updated_at)
   VALUES ('cred','example.notes','auth','test','bearer',ARRAY['read','write'],$1,now(),now())`,
          [ref],
        );
      } finally {
        await original.close();
      }
      await files.delete(ref);
      await expect(convertSqliteHome(input)).rejects.toThrow("credential");
      expect(existsSync(join(home, "pstdio.db.lock/sqlite-upgrade.json"))).toBe(false);
      await files.set(secret, ref);
      await convertSqliteHome(input);
      expect(await files.get(ref)).toBe(secret);
    }),
  30000,
);

test(
  "an unresolved archived mirror owner blocks SQLite publication without changing the original evidence",
  () =>
    temporary(async (home) => {
      const legacy = join(home, "pstdio.db");
      const exports = `${legacy}-migration-exports`;
      const archive = join(exports, "artifact_file_projection_roots.jsonl");
      await mkdir(exports, { recursive: true });
      const roots = `${JSON.stringify({ projection_key: "a".repeat(64) })}\n`;
      await writeFile(archive, roots);
      const db = await createDb({ path: legacy });
      await db.close();
      const proof = await readFile(`${archive}.admission.json`, "utf8");
      expect(JSON.parse(proof)).toMatchObject({ admitted: [] });
      const original = await digest(join(legacy, "global/pg_control"));

      await expect(convertSqliteHome(switchInput(home))).rejects.toThrow("owner needs repair");
      expect(existsSync(join(home, "pstdio.db.lock/sqlite-upgrade.json"))).toBe(false);
      expect(existsSync(join(home, "app.db"))).toBe(false);
      expect(await digest(join(legacy, "global/pg_control"))).toBe(original);
      expect(await readFile(archive, "utf8")).toBe(roots);
      expect(await readFile(`${archive}.admission.json`, "utf8")).toBe(proof);
    }, 1),
  30000,
);

test(
  "an admitted mirror survives purge, but changed admission evidence blocks a switch restart",
  () =>
    temporary(async (home) => {
      const input = switchInput(home);
      const folder = join(home, "pstdio.db-migration-exports");
      await mkdir(folder, { recursive: true });
      const archive = join(folder, "artifact_file_projection_roots.jsonl");
      const key = "c".repeat(64);
      await writeFile(archive, `${JSON.stringify({ projection_key: key })}\n`);
      const roots = createHash("sha256")
        .update(JSON.stringify([key]))
        .digest("hex");
      const proof = JSON.stringify({ format: 1, roots, admitted: [key] });
      await writeFile(`${archive}.admission.json`, proof);
      await expect(
        convertSqliteHome(input, (phase) => {
          if (phase === "committed") throw new Error("interrupted");
        }),
      ).rejects.toThrow("interrupted");
      await writeFile(`${archive}.admission.json`, JSON.stringify({ format: 1, roots, admitted: [] }));
      await expect(convertSqliteHome(input)).rejects.toThrow("changed");
      expect(existsSync(join(home, "app.db"))).toBe(false);
      await writeFile(`${archive}.admission.json`, proof);
      await convertSqliteHome(input);
      expect(existsSync(join(home, "app.db"))).toBe(true);
    }, 1),
  30000,
);
