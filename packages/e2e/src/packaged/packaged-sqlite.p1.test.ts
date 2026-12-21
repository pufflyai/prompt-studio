import { beforeAll, expect, test } from "bun:test";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { projectRecordId } from "@pstdio/sdk/data";
import { folderProjectInput } from "../helpers/folder-project";
import { runTestCommand } from "../scripts/run-test-command";
import { publishConversionFixture } from "./conversion-extension.fixture";
import { buildBinary } from "./packaged-helpers";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";
import { startRegistryWireFixture } from "./registry-wire.fixture";

beforeAll(buildBinary, 300_000);

test(
  "the compiled SQLite pilot migrates a fresh home and reopens its project outside the checkout",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "pst-packaged-sqlite-"));
    const home = join(root, "home");
    const folder = join(root, "project");
    mkdirSync(folder);
    mkdirSync(home);
    const starters = ["pstdio.home", "pstdio.session-browser", "pstdio.onboarding", "pstdio.skills"];
    const pilotBuild = process.env.E2E_SQLITE === "1";
    const env = {
      PSTDIO_HOME: home,
      PSTDIO_EXPERIMENTAL_SQLITE: "1",
      PSTDIO_DB_PATH: join(home, "pstdio.db"),
      ...(pilotBuild ? { PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify({ defaultExtensions: starters }) } : {}),
    };
    let child: ChildProcess | undefined;
    try {
      const first = await startPackagedServe(root, env);
      child = first.child;
      const name = "SQLite pilot";
      const created = await fetch(`${first.baseUrl}/v1/projects`, {
        method: "POST",
        headers: { ...runtimeAuthorization(first.descriptor), "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name }, folder)),
      });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as { id: string };
      await stopProcess(child);
      child = undefined;
      expect(existsSync(join(home, "app.db"))).toBe(true);
      const next = await startPackagedServe(root, env);
      child = next.child;
      const project = await fetch(`${next.baseUrl}/v1/projects/${id}`, {
        headers: runtimeAuthorization(next.descriptor),
      });
      expect(project.status).toBe(200);
      expect(await project.json()).toMatchObject({ name, id });
      expect(existsSync(env.PSTDIO_DB_PATH)).toBe(false);
      if (pilotBuild) {
        const response = await fetch(`${next.baseUrl}/v1/projects/${id}/extensions/ui`, {
          headers: runtimeAuthorization(next.descriptor),
        });
        expect(response.status).toBe(200);
        const ui = (await response.json()) as { extensions: { id: string }[] };
        expect(ui.extensions.map((extension) => extension.id).sort()).toEqual(starters.sort());
      }
    } finally {
      if (child) await stopProcess(child);
      rmSync(root, { recursive: true, force: true });
    }
  },
  PACKAGED_TEST_TIMEOUT,
);

test(
  "the compiled runtime resumes an interrupted PGlite conversion and keeps the project and device",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "pst-packaged-conversion-"));
    const home = join(root, "home");
    const folder = join(root, "project");
    mkdirSync(folder);
    mkdirSync(home);
    const registry = await startRegistryWireFixture();
    const env = {
      PSTDIO_EXTENSION_RELEASE_REF: `psx:${registry.origin}`,
      PSTDIO_HOME: home,
      PSTDIO_DB_PATH: join(home, "pstdio.db"),
      PSTDIO_ACCOUNT_FILE: join(home, "native-account.json"),
    };
    let child: ChildProcess | undefined;
    let startup = "";
    const start = async (engine: "0" | "1") => {
      startup = "";
      const runtime = await startPackagedServe(
        root,
        {
          ...env,
          PSTDIO_EXPERIMENTAL_SQLITE: engine,
          PSTDIO_DESKTOP_SIDECAR: "1",
        },
        undefined,
        undefined,
        (chunk, stream) => {
          if (stream === "stdout") startup += chunk.toString();
        },
      );
      child = runtime.child;
      return async (path: string, body?: unknown, status = 200) => {
        const response = await fetch(`${runtime.baseUrl}/v1/${path}`, {
          method: body ? "POST" : "GET",
          headers: { ...runtimeAuthorization(runtime.descriptor), "content-type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
        });
        const result = await response.json();
        expect(response.status, JSON.stringify(result).slice(0, 320)).toBe(status);
        return result;
      };
    };
    try {
      await publishConversionFixture(registry, root, "legacy");
      const legacy = await start("0");
      const name = "Before conversion";
      const { id } = (await legacy("projects", folderProjectInput({ name }, folder), 201)) as { id: string };
      const { environmentId } = (await legacy("environment")) as { environmentId: string };
      expect(environmentId).toBeString();
      const extensions = `projects/${id}/extensions`;
      const settingId = projectRecordId(id, "counter");
      const command = `${extensions}/commands/pstdio.notes.command.counter/execute`;
      const installed = (await legacy(
        `${extensions}/install`,
        { source: { kind: "catalog", name: "pstdio.notes" } },
        201,
      )) as { extension: { id: string; sourcePath: string } };
      expect(await legacy(command, {})).toMatchObject({ outcome: { ok: true, value: 41 } });
      if (child) await stopProcess(child);
      child = undefined;
      const control = "global/pg_control";
      expect(existsSync(join(env.PSTDIO_DB_PATH, control))).toBe(true);
      // The fallback KV kind is "setting". Only the replacement declares "tally".
      await publishConversionFixture(registry, root, "records", "tally");
      await runTestCommand(process.execPath, ["run", "test:interrupt-upgrade", basename(root), environmentId], {
        cwd: join(import.meta.dirname, "../../../pst-api"),
        env: { ...process.env, ...env, PSTDIO_TEST_UPGRADE_PATH: installed.extension.sourcePath },
      });
      const journal = join(home, "pstdio.db.lock/sqlite-upgrade.json");
      expect(existsSync(journal)).toBe(true);
      const backups = join(home, "backups");
      const originals = readdirSync(backups).filter((name) => /^sqlite-upgrade-[0-9]+$/.test(name));
      expect(originals).toHaveLength(1);
      for (let attempt = 0; attempt < 2; attempt++) {
        const sqlite = await start("1");
        if (attempt === 0) {
          expect(await sqlite(`${extensions}/${encodeURIComponent(installed.extension.id)}/upgrade`, {})).toMatchObject(
            { extension: { version: "2.0.0" } },
          );
        }
        expect(await sqlite(command, {})).toMatchObject({
          outcome: { ok: true, value: { id: settingId, before: 41 + attempt, after: 42 + attempt } },
        });
        expect(await sqlite("environment")).toMatchObject({ environmentId });
        expect(await sqlite(`projects/${id}`)).toMatchObject({ name, id });
        expect(existsSync(env.PSTDIO_DB_PATH)).toBe(false);
        expect(existsSync(join(backups, originals[0]!, "pstdio.db", control))).toBe(true);
        expect(existsSync(join(home, ".pstdio-sqlite-home-v1"))).toBe(true);
        if (child) await stopProcess(child);
        child = undefined;
        const phases = startup
          .split("\n")
          .filter((line) => line.startsWith("{") && line.includes('"runtime.startup.phase"'))
          .map((line) => JSON.parse(line))
          .filter((entry) => entry.event === "runtime.startup.phase")
          .map((entry) => entry.phase)
          .filter((phase) => ["database_sqlite_install", "database_migrated", "app_ready"].includes(phase));
        expect(phases).toEqual(
          attempt === 0
            ? ["database_sqlite_install", "database_migrated", "app_ready"]
            : ["database_migrated", "app_ready"],
        );
      }
    } finally {
      if (child) await stopProcess(child);
      await registry.close();
      rmSync(root, { recursive: true, force: true });
    }
  },
  PACKAGED_TEST_TIMEOUT,
);
