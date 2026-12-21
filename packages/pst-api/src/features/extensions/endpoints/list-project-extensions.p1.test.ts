import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { createTestHarnessRecord, createTestHarnessRegistry } from "../../harnesses/test-harness-registry";
import { createTestExtensionSource } from "../test-utils/create-test-extension-source";

const createFixture = (handle: EndpointApp, tempRoot: string) => {
  const { app } = handle;
  const pstHome = join(tempRoot, "home");
  const createProject = async (name: string) => {
    const response = await app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name })),
    });
    return response.json();
  };

  const seedInstance = async (
    projectId: string,
    fields: {
      name: string;
      extensionId: string;
      displayName: string;
      installName: string;
      enabled?: boolean;
      processEnvironment?: string[];
      enginesPstdio?: string;
      sourceKind?: "git" | "local_path";
      version?: string | null;
    },
  ) => {
    const sourcePath = createTestExtensionSource({
      extensionApiMode: handle.deps.extensionApiMode,
      ...fields,
      root: tempRoot,
    });
    const installedSource = await handle.deps.extensionService.registerInstalledSource({
      displayName: fields.displayName,
      extensionId: fields.extensionId,
      installName: fields.installName,
      manifest: {
        id: fields.extensionId,
        name: fields.name,
        displayName: fields.displayName,
        ...(fields.processEnvironment && { pstdio: { processEnvironment: fields.processEnvironment } }),
        ...(fields.enginesPstdio ? { enginesPstdio: fields.enginesPstdio } : {}),
      },
      name: fields.name,
      sourcePath,
      sourceKind: fields.sourceKind,
      version: fields.version ?? null,
    });

    const result = await handle.deps.extensionService.enableInstalledSourceForProject({
      displayName: fields.displayName,
      extensionId: fields.extensionId,
      installName: fields.installName,
      manifest: {
        id: fields.extensionId,
        name: fields.name,
        displayName: fields.displayName,
        ...(fields.processEnvironment && { pstdio: { processEnvironment: fields.processEnvironment } }),
        ...(fields.enginesPstdio ? { enginesPstdio: fields.enginesPstdio } : {}),
      },
      name: fields.name,
      projectId,
      sourcePath: installedSource.source_path,
      sourceKind: fields.sourceKind,
      version: fields.version ?? null,
    });

    if (fields.enabled === false) {
      await handle.deps.extensionService.setProjectExtensionEnabled(result.instance.id, false);
    }

    return { instanceId: result.instance.id, installedExtensionId: result.installedSource.id };
  };

  return { createProject, app, handle, tempRoot, pstHome, seedInstance };
};
const headers = { "x-pstdio-catalog-origins": "registry" };
const inventoryTests = (getFixture: () => ReturnType<typeof createFixture>) => {
  describe("GET /v1/projects/:projectId/extensions installed inventory", () => {
    test("lists discovered installed sources as disabled project extensions", async () => {
      const fixture = getFixture();
      const project = await fixture.createProject("Discovered Extension Project");
      const sourcePath = createTestExtensionSource({
        extensionApiMode: fixture.handle.deps.extensionApiMode,
        root: fixture.tempRoot,
        name: "discovered-extension",
        displayName: "Discovered Extension",
        installName: "discovered-extension-source",
      });

      const synced = await fixture.handle.deps.extensionService.syncInstalledSourceForProject({
        displayName: "Discovered Extension",
        extensionId: "test.discovered-extension",
        installName: "discovered-extension-source",
        manifest: {
          displayName: "Discovered Extension",
          id: "test.discovered-extension",
          name: "discovered-extension",
        },
        name: "discovered-extension",
        projectId: project.id,
        sourcePath,
      });

      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions`);
      expect(res.status).toBe(200);

      const body = await res.json();
      const row = body.extensions.find((entry: { id: string }) => entry.id === synced!.instance.id);

      expect(row).toMatchObject({
        displayName: "Discovered Extension",
        enabled: false,
        installName: "discovered-extension-source",
        name: "discovered-extension",
        projectId: project.id,
      });
    });
    test("environment permissions skip disabled copies whose folders are gone", async () => {
      const fixture = getFixture();
      const project = await fixture.createProject("Environment copies");
      const extensionId = "test.environment-copies";
      for (const name of ["FIRST_KEY", "SECOND_KEY"]) {
        await fixture.seedInstance(project.id, {
          name: "environment-copies",
          extensionId,
          displayName: "Environment copies",
          installName: name.toLowerCase(),
          enabled: false,
          processEnvironment: [name],
        });
      }
      const [removed, remaining] = await fixture.handle.deps.extensionService.listProjectExtensionInstances(project.id);
      rmSync(removed!.installedSource.source_path, { recursive: true });

      const list = await fixture.app.request(`/v1/projects/${project.id}/extensions?installedOnly=true`);
      const { extensions } = await list.json();
      expect(extensions).toMatchObject([{ id: remaining!.instance.id, enabled: false }]);
      const permission = await fixture.app.request(
        `/v1/projects/${project.id}/extension-process-environment/${extensionId}`,
      );
      expect((await permission.json()).requested).toEqual(extensions[0].processEnvironment);
    });

    test("lists installed extensions while the marketplace catalog is pending", async () => {
      const fixture = getFixture();
      const project = await fixture.createProject("Offline extensions");
      const seeded = await fixture.seedInstance(project.id, {
        name: "offline-tool",
        extensionId: "test.offline-tool",
        displayName: "Offline Tool",
        installName: "offline-tool",
      });
      const service = fixture.handle.deps.extensionUpgradeService!;
      const getCatalog = service.getCatalog!;
      const resume = Promise.withResolvers<void>();
      service.getCatalog = async () => {
        await resume.promise;
        return getCatalog();
      };
      const pending = fixture.app.request(`/v1/projects/${project.id}/extensions?installedOnly=true`);
      try {
        const response = await Promise.race([pending, Bun.sleep(2_000).then(() => null)]);
        expect(response?.status).toBe(200);
        const body = await response!.json();
        expect(body.extensions).toContainEqual(expect.objectContaining({ id: seeded.instanceId, enabled: true }));
        expect(body.marketplace).toEqual([]);
      } finally {
        resume.resolve();
        service.getCatalog = getCatalog;
        await pending;
      }
    });
  });

  describe("GET /v1/projects/:projectId/extensions read boundary", () => {
    test("does not discover globally installed extensions during a list request", async () => {
      const fixture = getFixture();
      const project = await fixture.createProject("Late Discovery Extension Project");
      createTestExtensionSource({
        extensionApiMode: fixture.handle.deps.extensionApiMode,
        root: fixture.pstHome,
        name: "late-discovered-extension",
        displayName: "Late Discovered Extension",
        installName: "late-discovered-extension-source",
      });

      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions`);
      expect(res.status).toBe(200);

      const body = await res.json();
      const row = body.extensions.find(
        (entry: { installName: string }) => entry.installName === "late-discovered-extension-source",
      );

      expect(row).toBeUndefined();
    });

    test("returns 404 when project does not exist", async () => {
      const fixture = getFixture();
      const res = await fixture.app.request("/v1/projects/missing-project/extensions");
      expect(res.status).toBe(404);
    });
  });
};
describeProjectApp("list project extensions", (setup) => {
  let fixture: ReturnType<typeof createFixture>;
  let registry: ReturnType<typeof Bun.serve>;
  beforeAll(() => {
    registry = Bun.serve({
      port: 0,
      fetch: () =>
        Response.json({
          items: [
            { id: "pstdio.harness-pi", displayName: "Pi", icon: "Terminal", description: "" },
            { id: "pstdio.planner", displayName: "Project Planner", description: "" },
          ],
          nextCursor: null,
        }),
    });
  });
  setup(
    (host, root) => {
      fixture = createFixture(host, root);
    },
    () => ({
      harnessRegistry: createTestHarnessRegistry([createTestHarnessRecord("claude-code")]),
      release: { source: "registry", ref: `psx:${registry.url.origin}` },
    }),
  );
  afterAll(async () => {
    await registry?.stop(true);
  });
  inventoryTests(() => fixture);
  describe("GET /v1/projects/:projectId/extensions", () => {
    test("keeps unlisted installed extensions visible and recoverable without offering new downloads", async () => {
      const project = await fixture.createProject("Unlisted extension recovery");
      const seeded = await fixture.seedInstance(project.id, {
        name: "servicing-only",
        extensionId: "test.servicing-only",
        displayName: "Servicing only",
        installName: "servicing-only",
        enabled: false,
        enginesPstdio: "^0.0.9",
        sourceKind: "local_path",
      });
      const response = await fixture.app.request(`/v1/projects/${project.id}/extensions`);
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.extensions).toContainEqual(
        expect.objectContaining({ id: seeded.instanceId, enabled: false, canUpgrade: false }),
      );
      expect(body.marketplace).not.toContainEqual(expect.objectContaining({ installName: "servicing-only" }));
    });

    test("returns stable IDs and icons for downloadable extensions", async () => {
      const project = await fixture.createProject("Extension identity");
      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions`, { headers });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.marketplace).toContainEqual(
        expect.objectContaining({
          installName: "pstdio.harness-pi",
          extensionId: "pstdio.harness-pi",
          icon: "Terminal",
          visibility: "public",
        }),
      );
    });

    test("lists both enabled and disabled instances with source metadata", async () => {
      const project = await fixture.createProject("Extensions List Project");

      const enabled = await fixture.seedInstance(project.id, {
        name: "list-enabled",
        extensionId: "test.list-enabled",
        displayName: "List Enabled",
        installName: "list-enabled-source",
        version: "1.2.3",
      });

      const disabled = await fixture.seedInstance(project.id, {
        name: "list-disabled",
        extensionId: "test.list-disabled",
        displayName: "List Disabled",
        installName: "list-disabled-source",
        enabled: false,
      });

      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions`);
      expect(res.status).toBe(200);

      const body = await res.json();
      expect(Array.isArray(body.extensions)).toBe(true);

      const byId = new Map<string, (typeof body.extensions)[number]>(
        body.extensions.map((entry: { id: string }) => [entry.id, entry]),
      );

      const enabledRow = byId.get(enabled.instanceId);
      expect(enabledRow).toBeDefined();
      expect(enabledRow?.enabled).toBe(true);
      expect(enabledRow?.name).toBe("list-enabled");
      expect(enabledRow?.displayName).toBe("List Enabled");
      expect(enabledRow).toMatchObject({ ownership: "mine", visibility: "unknown" });
      expect(enabledRow?.installName).toBe("list-enabled-source");
      expect(enabledRow?.installedExtensionId).toBe(enabled.installedExtensionId);
      expect(enabledRow?.extensionId).toBe("test.list-enabled");
      expect(enabledRow?.version).toBe("1.2.3");
      expect(enabledRow?.sourcePath).toContain("list-enabled-source");
      expect(enabledRow?.projectId).toBe(project.id);

      const disabledRow = byId.get(disabled.instanceId);
      expect(disabledRow).toBeDefined();
      expect(disabledRow?.enabled).toBe(false);
      expect(disabledRow?.name).toBe("list-disabled");
    });
  });
  describe("Extension compatibility and release sources", () => {
    test("reports an incompatible adopted extension as an error", async () => {
      const project = await fixture.createProject("Incompatible Extension Project");
      const seeded = await fixture.seedInstance(project.id, {
        name: "incompatible-extension",
        extensionId: "test.incompatible-extension",
        displayName: "Incompatible Extension",
        installName: "incompatible-extension-source",
        enginesPstdio: "^0.0.9",
        sourceKind: "git",
      });

      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions`);
      expect(res.status).toBe(200);

      const body = await res.json();
      const row = body.extensions.find((entry: { id: string }) => entry.id === seeded.instanceId);

      expect(row).toMatchObject({
        canUpgrade: false,
        status: "error",
        lastError: { code: "extension_manifest_unsupported_api_version" },
      });
    });

    test("keeps a healthy local-first core extension under local source control", async () => {
      const project = await fixture.createProject("Local Core Extension Project");
      const seeded = await fixture.seedInstance(project.id, {
        name: "pstdio-planner",
        extensionId: "pstdio.planner",
        displayName: "Project Planner",
        installName: "pstdio-planner",
        enginesPstdio: `^${fixture.handle.deps.extensionApiMode.apiVersion}`,
        sourceKind: "local_path",
        version: "0.10.0",
      });

      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions`);
      expect(res.status).toBe(200);

      const body = await res.json();
      const row = body.extensions.find((entry: { id: string }) => entry.id === seeded.instanceId);

      expect(row).toMatchObject({
        canUpgrade: false,
        installName: "planner",
        status: "loaded",
        version: "0.10.0",
      });
    });

    test("leaves incompatible local copies without provenance unchanged", async () => {
      const project = await fixture.createProject("Incompatible Core Extension Project");
      const seeded = await fixture.seedInstance(project.id, {
        name: "pstdio-skills",
        extensionId: "pstdio.skills",
        displayName: "Prompt Studio Skills",
        installName: "pstdio-skills",
        enginesPstdio: "^0.0.9",
        sourceKind: "local_path",
        version: "0.3.0",
      });

      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions`);
      expect(res.status).toBe(200);

      const body = await res.json();
      const row = body.extensions.find((entry: { id: string }) => entry.id === seeded.instanceId);

      expect(row).toMatchObject({
        canUpgrade: false,
        installName: "skills",
        status: "error",
        lastError: { code: "extension_manifest_unsupported_api_version" },
        version: "0.3.0",
      });
    });

    test("lists uninstalled compatible PSX extensions for registry clients", async () => {
      const project = await fixture.createProject("Extension Marketplace Project");
      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions`, { headers });
      expect(res.status).toBe(200);

      const body = await res.json();
      expect(body.marketplace).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            displayName: "Project Planner",
            installName: "pstdio.planner",
            installed: false,
            origin: {
              kind: "registry",
              path: "pstdio.planner",
              ref: `psx:${registry.url.origin}`,
              url: registry.url.origin,
            },
            publisher: "pstdio",
          }),
        ]),
      );
      expect(body.marketplace.every((entry: Record<string, unknown>) => !("repositoryPath" in entry))).toBe(true);
      expect(body.marketplace.every((entry: Record<string, unknown>) => !("scope" in entry))).toBe(true);
    });
  });
});
