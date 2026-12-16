import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { createTestApp } from "../../../test-utils/create-test-app";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import type { AppBindings } from "../../../types";
import { testHarnessId } from "../../harnesses/test-harness-registry";

const OPENCODE_ID = testHarnessId("opencode");

let app: OpenAPIHono<AppBindings>;
let appHandle: Awaited<ReturnType<typeof createTestApp>>;
let tempRoot: string;
let previousPstdioHome: string | undefined;
let previousDefaultExtensions: string | undefined;
let previousLogTargets: string | undefined;

const writeExtensionFixture = (dir: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name: "default-fixture",
      version: "1.0.0",
      displayName: "Default Fixture",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    }),
  );
  writeFileSync(join(dir, "extension.ts"), `export default {};`);
};

const restoreExtensionEnv = (previous: { defaultExtensions: string | undefined; pstdioHome: string | undefined }) => {
  if (previous.pstdioHome === undefined) {
    delete process.env.PSTDIO_HOME;
  } else {
    process.env.PSTDIO_HOME = previous.pstdioHome;
  }
  if (previous.defaultExtensions === undefined) {
    delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
  } else {
    process.env.PSTDIO_DEFAULT_EXTENSIONS = previous.defaultExtensions;
  }
};

beforeAll(async () => {
  tempRoot = mkdtempSync(join(tmpdir(), "pstdio-api-create-project-test-"));
  previousPstdioHome = process.env.PSTDIO_HOME;
  previousDefaultExtensions = process.env.PSTDIO_DEFAULT_EXTENSIONS;
  previousLogTargets = process.env.PSTDIO_LOG_TARGETS;
  process.env.PSTDIO_HOME = join(tempRoot, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  process.env.PSTDIO_LOG_TARGETS = "stdout";

  appHandle = await createTestApp({
    databasePath: ":memory:",
    storageRoot: join(tempRoot, "storage"),
  });
  app = appHandle.app;
});

afterAll(async () => {
  await appHandle.close();
  if (previousPstdioHome === undefined) {
    delete process.env.PSTDIO_HOME;
  } else {
    process.env.PSTDIO_HOME = previousPstdioHome;
  }
  if (previousDefaultExtensions === undefined) {
    delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
  } else {
    process.env.PSTDIO_DEFAULT_EXTENSIONS = previousDefaultExtensions;
  }
  if (previousLogTargets === undefined) {
    delete process.env.PSTDIO_LOG_TARGETS;
  } else {
    process.env.PSTDIO_LOG_TARGETS = previousLogTargets;
  }
  rmSync(tempRoot, { recursive: true, force: true });
});

describe("POST /v1/projects", () => {
  test("creates a project and returns 201", async () => {
    const res = await app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Test Project", agents: [OPENCODE_ID] })),
    });

    expect(res.status).toBe(201);

    const body = await res.json();
    expect(body.name).toBe("Test Project");
    expect(body.id).toBeDefined();
    expect(body.default_agent_id).toBeNull();
    expect(body.default_agent_model).toBeNull();
    expect(await appHandle.deps.workspaceService.getDefault(body.id)).toMatchObject({
      initializing: false,
      setup_error: null,
      provider_state: "ready",
    });
  });

  test("a new machine without Git can open a folder project and save its startup log", async () => {
    const input = folderProjectInput({ name: "Plain folder" });
    const which = Bun.which.bind(Bun);
    const lookup = spyOn(Bun, "which").mockImplementation((name, options) =>
      name === "git" ? null : which(name, options),
    );
    try {
      expect(Bun.which("git")).toBeNull();
      const headers = { "content-type": "application/json" };
      const response = await app.request("/v1/projects", { method: "POST", headers, body: JSON.stringify(input) });
      expect(response.status).toBe(201);
      const project = await response.json();
      expect(project).toMatchObject({ startup_script: null, startupScript: null });
      const workspace = await appHandle.deps.workspaceService.getDefault(project.id);
      expect(workspace).toMatchObject({ provider_id: "pstdio.root", provider_state: "ready", setup_error: null });
      const log = await app.request(`/v1/workspaces/${workspace!.id}/startup-log`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ content_base64: Buffer.from("Setup complete").toString("base64") }),
      });
      expect(log.status).toBe(200);
      const { file_id } = await log.json();
      expect(file_id).toBeTruthy();
      expect((await appHandle.deps.workspaceService.getDefault(project.id))?.startup_log_file_id).toBe(file_id);
    } finally {
      lookup.mockRestore();
    }
  });

  test("returns 400 when request body contains unknown keys", async () => {
    const res = await app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Strict Project", unknown_key: "value" })),
    });

    expect(res.status).toBe(400);
  });

  test("creates the project with a warning when default extension setup fails", async () => {
    const isolatedRoot = mkdtempSync(join(tmpdir(), "pstdio-api-create-project-rollback-test-"));
    const databasePath = join(isolatedRoot, "db.sqlite");
    const projectName = "Project With Extension Warning";
    const missingExtension = join(isolatedRoot, "missing-extension");
    const previous = {
      defaultExtensions: process.env.PSTDIO_DEFAULT_EXTENSIONS,
      pstdioHome: process.env.PSTDIO_HOME,
    };
    process.env.PSTDIO_HOME = join(isolatedRoot, "home");
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([
      { source: missingExtension, installName: "missing-default" },
    ]);

    try {
      const handle = await createTestApp({
        databasePath,
        storageRoot: join(isolatedRoot, "storage"),
      });

      try {
        const createRes = await handle.app.request("/v1/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(folderProjectInput({ name: projectName })),
        });

        expect(createRes.status).toBe(201);
        const body = (await createRes.json()) as {
          extension_warnings?: Array<{ code: string; extension: string; message: string }>;
        };
        expect(body.extension_warnings).toEqual([
          {
            code: "extension_setup_failed",
            extension: "missing-default",
            message: `Extension source folder not found: ${missingExtension}`,
          },
        ]);
      } finally {
        await handle.close();
      }

      const verification = await createTestApp({
        databasePath,
        storageRoot: join(isolatedRoot, "verification-storage"),
      });

      try {
        const listRes = await verification.app.request("/v1/projects/query");
        expect(listRes.status).toBe(200);

        const projects = (await listRes.json()).items as { name: string }[];
        expect(projects.some((project) => project.name === projectName)).toBe(true);
      } finally {
        await verification.close();
      }
    } finally {
      restoreExtensionEnv(previous);
      rmSync(isolatedRoot, { recursive: true, force: true });
    }
  });

  test("installs configured default extensions only for the first project", async () => {
    const isolatedRoot = mkdtempSync(join(tmpdir(), "pstdio-api-default-extension-test-"));
    const sourcePath = join(isolatedRoot, "default-extension");
    const homePath = join(isolatedRoot, "home");
    const previous = {
      defaultExtensions: process.env.PSTDIO_DEFAULT_EXTENSIONS,
      pstdioHome: process.env.PSTDIO_HOME,
    };
    writeExtensionFixture(sourcePath);

    process.env.PSTDIO_HOME = homePath;
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([
      { source: sourcePath, installName: "default-fixture", skipInstall: true, force: true },
    ]);

    try {
      const handle = await createTestApp({
        databasePath: ":memory:",
        storageRoot: join(isolatedRoot, "storage"),
      });

      try {
        const firstRes = await handle.app.request("/v1/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(folderProjectInput({ name: "First Extension Project" })),
        });
        expect(firstRes.status).toBe(201);
        const firstProject = (await firstRes.json()) as { id: string };

        const installedPath = join(homePath, "extensions", "default-fixture");
        expect(existsSync(join(installedPath, "extension.ts"))).toBe(true);
        const firstProjectExtensions = await handle.deps.extensionService.listProjectExtensionInstances(
          firstProject.id,
        );
        expect(firstProjectExtensions).toEqual([
          expect.objectContaining({
            instance: expect.objectContaining({ enabled: true }),
            installedSource: expect.objectContaining({ install_name: "default-fixture" }),
          }),
        ]);

        writeFileSync(join(installedPath, "user-edit.txt"), "preserve");

        const secondRes = await handle.app.request("/v1/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(folderProjectInput({ name: "Second Extension Project" })),
        });
        expect(secondRes.status).toBe(201);
        expect(existsSync(join(installedPath, "user-edit.txt"))).toBe(true);
      } finally {
        await handle.close();
      }
    } finally {
      restoreExtensionEnv(previous);
      rmSync(isolatedRoot, { recursive: true, force: true });
    }
  });
});
