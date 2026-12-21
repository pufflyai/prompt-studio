import { beforeAll, expect, test } from "bun:test";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { runTestCommand } from "../scripts/run-test-command";
import { buildBinary } from "./packaged-helpers";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";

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
    const env = {
      PSTDIO_HOME: home,
      PSTDIO_DB_PATH: join(home, "pstdio.db"),
      PSTDIO_ACCOUNT_FILE: join(home, "native-account.json"),
    };
    let child: ChildProcess | undefined;
    const start = async (engine: "0" | "1") => {
      const runtime = await startPackagedServe(root, { ...env, PSTDIO_EXPERIMENTAL_SQLITE: engine });
      child = runtime.child;
      return async (path: string, body?: unknown) => {
        const response = await fetch(`${runtime.baseUrl}/v1/${path}`, {
          method: body ? "POST" : "GET",
          headers: { ...runtimeAuthorization(runtime.descriptor), "content-type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
        });
        expect(response.status).toBe(body ? 201 : 200);
        return response.json();
      };
    };
    try {
      const legacy = await start("0");
      const name = "Before conversion";
      const { id } = (await legacy("projects", folderProjectInput({ name }, folder))) as { id: string };
      const { environmentId } = (await legacy("environment")) as { environmentId: string };
      expect(environmentId).toBeString();
      if (child) await stopProcess(child);
      child = undefined;
      const control = "global/pg_control";
      expect(existsSync(join(env.PSTDIO_DB_PATH, control))).toBe(true);
      await runTestCommand(process.execPath, ["run", "test:interrupt-upgrade", basename(root), environmentId], {
        cwd: join(import.meta.dirname, "../../../pst-api"),
      });
      const journal = join(home, "pstdio.db.lock/sqlite-upgrade.json");
      expect(existsSync(journal)).toBe(true);
      for (let attempt = 0; attempt < 2; attempt++) {
        const sqlite = await start("1");
        expect(await sqlite("environment")).toMatchObject({ environmentId });
        expect(await sqlite(`projects/${id}`)).toMatchObject({ name, id });
        expect(existsSync(env.PSTDIO_DB_PATH)).toBe(false);
        expect(existsSync(join(home, "backups/sqlite-upgrade-129/pstdio.db", control))).toBe(true);
        expect(existsSync(join(home, ".pstdio-sqlite-home-v1"))).toBe(true);
        if (child) await stopProcess(child);
        child = undefined;
      }
    } finally {
      if (child) await stopProcess(child);
      rmSync(root, { recursive: true, force: true });
    }
  },
  PACKAGED_TEST_TIMEOUT,
);
