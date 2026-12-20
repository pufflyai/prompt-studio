import { beforeAll, expect, test } from "bun:test";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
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
