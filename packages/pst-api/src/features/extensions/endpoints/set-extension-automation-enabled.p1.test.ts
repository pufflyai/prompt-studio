import { describe, expect, test } from "bun:test";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { createTestHarnessRecord, createTestHarnessRegistry } from "../../harnesses/test-harness-registry";
import { hashExtensionSource, loadExtensionSource } from "../extension-runtime";
import { createTestScheduledExtensionSource } from "../test-utils/create-test-extension-source";

describeProjectApp("set extension automation enabled", (setup) => {
  let app: EndpointApp["app"];
  let handle: EndpointApp;
  let tempRoot: string;
  let counter = 0;

  setup(
    (host, root) => {
      handle = host;
      app = host.app;
      tempRoot = root;
    },
    () => ({ harnessRegistry: createTestHarnessRegistry([createTestHarnessRecord("claude-code")]) }),
  );
  const createProject = async (name: string) => {
    const response = await app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name })),
    });
    return response.json();
  };

  const seedScheduledInstance = async (projectId: string) => {
    counter += 1;
    const installName = `automation-source-${counter}`;
    const name = `test-automation-${counter}`;
    const sourcePath = createTestScheduledExtensionSource({
      extensionApiMode: handle.deps.extensionApiMode,
      displayName: `Automation ${counter}`,
      installName,
      name,
      root: tempRoot,
      version: "1.0.0",
    });
    const loaded = await loadExtensionSource(sourcePath, { extensionApiMode: handle.deps.extensionApiMode });
    const result = await handle.deps.extensionService.enableInstalledSourceForProject({
      displayName: loaded.metadata.displayName,
      extensionId: loaded.metadata.id,
      installName,
      manifest: loaded.manifest,
      name: loaded.metadata.name,
      projectId,
      sourceHash: hashExtensionSource(sourcePath),
      sourcePath,
      version: loaded.metadata.version ?? null,
    });

    return { instanceId: result.instance.id, automationId: `test.${name}.schedule.heartbeat` };
  };

  const fetchAutomations = async (projectId: string) => {
    const res = await app.request(`/v1/projects/${projectId}/extensions/ui`);
    expect(res.status).toBe(200);
    const body = await res.json();
    return body.automations as Array<{ id: string; extensionInstanceId?: string; enabled: boolean }>;
  };

  describe("PATCH /v1/projects/:projectId/extensions/:instanceId/automations/:automationId", () => {
    test("automations default to enabled and can be toggled off", async () => {
      const project = await createProject("Automation Toggle Project");
      const { instanceId, automationId } = await seedScheduledInstance(project.id);

      const before = await fetchAutomations(project.id);
      expect(before.find((automation) => automation.id === automationId)).toMatchObject({
        enabled: true,
        extensionInstanceId: instanceId,
      });

      const res = await app.request(`/v1/projects/${project.id}/extensions/${instanceId}/automations/${automationId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ id: automationId, enabled: false });

      const after = await fetchAutomations(project.id);
      expect(after.find((automation) => automation.id === automationId)).toMatchObject({ enabled: false });
    });

    test("returns 404 for an automation the extension does not declare", async () => {
      const project = await createProject("Automation Missing Project");
      const { instanceId } = await seedScheduledInstance(project.id);

      const res = await app.request(`/v1/projects/${project.id}/extensions/${instanceId}/automations/unknown.nope`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      expect(res.status).toBe(404);
    });
  });
});
