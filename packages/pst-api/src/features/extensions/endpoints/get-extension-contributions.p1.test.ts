import { describe, expect, test } from "bun:test";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { hashExtensionSource, loadExtensionSource } from "../extension-runtime";
import { createTestScheduledExtensionSource } from "../test-utils/create-test-extension-source";

describeProjectApp("get extension contributions", (setup) => {
  let app: EndpointApp["app"];
  let handle: EndpointApp;
  let tempRoot: string;

  setup((host, root) => {
    handle = host;
    app = host.app;
    tempRoot = root;
  });
  const createProject = async (name: string) => {
    const response = await app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name })),
    });
    return response.json();
  };

  describe("GET /v1/projects/:projectId/extensions/:instanceId/contributions", () => {
    test("lists contributions for a disabled extension", async () => {
      const project = await createProject("Disabled Contributions Project");
      const name = "test-disabled-contrib";
      const sourcePath = createTestScheduledExtensionSource({
        extensionApiMode: handle.deps.extensionApiMode,
        displayName: "Disabled Contrib",
        installName: name,
        name,
        root: tempRoot,
        version: "1.0.0",
      });
      const loaded = await loadExtensionSource(sourcePath, { extensionApiMode: handle.deps.extensionApiMode });
      const result = await handle.deps.extensionService.enableInstalledSourceForProject({
        displayName: loaded.metadata.displayName,
        extensionId: loaded.metadata.id,
        installName: name,
        manifest: loaded.manifest,
        name: loaded.metadata.name,
        projectId: project.id,
        sourceHash: hashExtensionSource(sourcePath),
        sourcePath,
        version: loaded.metadata.version ?? null,
      });

      await handle.deps.extensionService.setProjectExtensionEnabled(result.instance.id, false);

      const res = await app.request(`/v1/projects/${project.id}/extensions/${result.instance.id}/contributions`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.commands.map((command: { id: string }) => command.id)).toContain(`test.${name}.command.heartbeat`);
      expect(body.automations.map((automation: { id: string }) => automation.id)).toContain(
        `test.${name}.schedule.heartbeat`,
      );
    });

    test("returns 404 for an unknown instance", async () => {
      const project = await createProject("Missing Contributions Project");
      const res = await app.request(`/v1/projects/${project.id}/extensions/nope/contributions`);
      expect(res.status).toBe(404);
    });
  });
});
