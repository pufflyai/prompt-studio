import { describe, expect } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { testProjectHome } from "../../../test-utils/test-project-home";
import { testEndpoint } from "../../../test-utils/test-with-app";
import { testHarnessId } from "../../harnesses/test-harness-registry";

const OPENCODE_ID = testHarnessId("opencode");

const writeExtensionFixture = (dir: string, apiVersion: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name: "default-fixture",
      version: "1.0.0",
      displayName: "Default Fixture",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${apiVersion}` },
    }),
  );
  writeFileSync(join(dir, "extension.ts"), `export default {};`);
};

describe("POST /v1/projects", () => {
  testEndpoint("creates a project and returns 201", async ({ app, deps }) => {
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
    expect(await deps.workspaceService.getDefault(body.id)).toMatchObject({
      initializing: false,
      setup_error: null,
      provider_state: "ready",
    });
  });

  testEndpoint("returns 400 when request body contains unknown keys", async ({ app }) => {
    const res = await app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Strict Project", unknown_key: "value" })),
    });

    expect(res.status).toBe(400);
  });

  testProjectHome("creates the project with a warning when default extension setup fails", async ({ root, open }) => {
    const projectName = "Project With Extension Warning";
    const missingExtension = join(root, "missing-extension");
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([
      { source: missingExtension, installName: "missing-default" },
    ]);

    const handle = await open();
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

    const verification = await open();
    try {
      const listRes = await verification.app.request("/v1/projects");
      expect(listRes.status).toBe(200);

      const projects = (await listRes.json()) as { name: string }[];
      expect(projects.some((project) => project.name === projectName)).toBe(true);
    } finally {
      await verification.close();
    }
  });

  testProjectHome(
    "installs configured default extensions only for the first project",
    async ({ root, home, mode, open }) => {
      const sourcePath = join(root, "default-extension");
      writeExtensionFixture(sourcePath, mode.apiVersion);
      process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([
        { source: sourcePath, installName: "default-fixture", skipInstall: true, force: true },
      ]);

      const handle = await open();
      try {
        const firstRes = await handle.app.request("/v1/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(folderProjectInput({ name: "First Extension Project" })),
        });
        expect(firstRes.status).toBe(201);
        const firstProject = (await firstRes.json()) as { id: string };

        const installedPath = join(home, "extensions", "default-fixture");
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
    },
  );
});
