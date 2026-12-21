import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { writeProvisionHarnessExtension } from "../../../test-utils/write-provision-harness-extension";
import { createTestHarnessRecord, createTestHarnessRegistry } from "../../harnesses/test-harness-registry";
import { provisionProjectWorkspaces } from "../../workspaces/provision-coordinator";
import { hashExtensionSource, loadExtensionSource } from "../extension-runtime";
import { createTestExtensionSource, createTestSkillExtensionSource } from "../test-utils/create-test-extension-source";

const createFixture = (handle: EndpointApp, tempRoot: string) => {
  const { app } = handle;
  const pstHome = join(tempRoot, "home");
  let counter = 0;
  const createProject = async (name: string) => {
    const response = await app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name })),
    });
    return response.json();
  };

  const seedEnabledInstance = async (projectId: string) => {
    counter += 1;
    const installName = `uninstall-source-${counter}`;
    const name = `test-uninstall-${counter}`;
    const displayName = `Uninstall ${counter}`;
    const sourcePath = createTestExtensionSource({
      extensionApiMode: handle.deps.extensionApiMode,
      displayName,
      installName,
      name,
      root: pstHome,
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
      sourcePath,
      version: loaded.metadata.version,
    });

    return {
      instanceId: result.instance.id,
      installedExtensionId: result.installedSource.id,
      installName,
      name,
      displayName,
      sourcePath,
    };
  };

  const seedEnabledSkillInstance = async (projectId: string) => {
    counter += 1;
    const installName = `uninstall-skill-source-${counter}`;
    const sourcePath = createTestSkillExtensionSource({
      extensionApiMode: handle.deps.extensionApiMode,
      displayName: `Uninstall Skill ${counter}`,
      installName,
      name: `test-uninstall-skill-${counter}`,
      root: pstHome,
      skillKey: "lab",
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

    return { instanceId: result.instance.id };
  };

  // Enable a harness extension whose workspace.provision hook syncs skills into .claude/skills,
  // so provisioning materializes (and prunes) the agent dir like the real harness extensions.
  const enableProvisionHarness = async (projectId: string) => {
    const sourcePath = writeProvisionHarnessExtension(
      pstHome,
      {
        installName: `provision-harness-${projectId}`,
        localId: "claude-code",
        skillsDir: ".claude/skills",
      },
      handle.deps.extensionApiMode,
    );
    const loaded = await loadExtensionSource(sourcePath, { extensionApiMode: handle.deps.extensionApiMode });
    await handle.deps.extensionService.enableInstalledSourceForProject({
      displayName: loaded.metadata.displayName,
      extensionId: loaded.metadata.id,
      installName: `provision-harness-${projectId}`,
      manifest: loaded.manifest,
      name: loaded.metadata.name,
      projectId,
      sourceHash: hashExtensionSource(sourcePath),
      sourcePath,
      version: loaded.metadata.version ?? null,
    });
  };

  const provisionProjectFolder = async (projectId: string) => {
    const workspace = await handle.deps.workspaceService.getDefault(projectId);
    await provisionProjectWorkspaces(handle.deps, projectId);
    return workspace!.root_path!;
  };

  return {
    createProject,
    app,
    handle,
    tempRoot,
    pstHome,
    seedEnabledInstance,
    seedEnabledSkillInstance,
    enableProvisionHarness,
    provisionProjectFolder,
  };
};
describeProjectApp("uninstall project extension", (setup) => {
  let fixture: ReturnType<typeof createFixture>;
  setup(
    (host, root) => {
      fixture = createFixture(host, root);
    },
    () => ({ harnessRegistry: createTestHarnessRegistry([createTestHarnessRecord("claude-code")]) }),
  );
  describe("DELETE /v1/projects/:projectId/extensions/:instanceId", () => {
    test("removes the extension and installed source files", async () => {
      const project = await fixture.createProject("Uninstall Project");
      const { instanceId, installName, sourcePath } = await fixture.seedEnabledInstance(project.id);
      expect(existsSync(sourcePath)).toBe(true);

      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions/${instanceId}`, {
        method: "DELETE",
      });
      expect(res.status).toBe(204);

      const listRes = await fixture.app.request(`/v1/projects/${project.id}/extensions`);
      const list = await listRes.json();
      expect(list.extensions.find((entry: { id: string }) => entry.id === instanceId)).toBeUndefined();

      const stillInstalled = await fixture.handle.deps.extensionService.getInstalledSource(installName);
      expect(stillInstalled).toBeNull();
      expect(existsSync(sourcePath)).toBe(false);
    });

    test("deletes repo-local extension files so repo sync cannot resurrect the extension", async () => {
      const counter = crypto.randomUUID();
      const project = await fixture.createProject(`Delete Repo Extension Project ${counter}`);
      const name = `test-repo-delete-${counter}`;
      const repoExtensionsRoot = join(fixture.tempRoot, `repo-${counter}`, ".pstdio", "extensions");
      const sourcePath = createTestExtensionSource({
        extensionApiMode: fixture.handle.deps.extensionApiMode,
        displayName: `Repo Delete ${counter}`,
        installName: name,
        name,
        root: join(repoExtensionsRoot, ".."),
        version: "1.0.0",
      });

      const result = await fixture.handle.deps.extensionService.enableInstalledSourceForProject({
        displayName: `Repo Delete ${counter}`,
        extensionId: `test.repo-delete-${counter}`,
        installName: name,
        manifest: { id: `test.repo-delete-${counter}`, name, displayName: `Repo Delete ${counter}` },
        name,
        projectId: project.id,
        sourcePath,
        version: "1.0.0",
      });
      expect(existsSync(sourcePath)).toBe(true);

      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions/${result.instance.id}`, {
        method: "DELETE",
      });
      expect(res.status).toBe(204);
      expect(existsSync(sourcePath)).toBe(false);
    });

    test("removes extension skills from configured agent repos", async () => {
      const project = await fixture.createProject("Uninstall Skill Project");
      await fixture.enableProvisionHarness(project.id);
      const { instanceId } = await fixture.seedEnabledSkillInstance(project.id);
      const repoPath = await fixture.provisionProjectFolder(project.id);
      const skillPath = join(repoPath, ".claude", "skills", "lab", "SKILL.md");
      expect(existsSync(skillPath)).toBe(true);

      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions/${instanceId}`, {
        method: "DELETE",
      });

      expect(res.status).toBe(204);
      expect(existsSync(skillPath)).toBe(false);
    });

    const seedTicket = async (projectId: string, instanceId: string) => {
      const service = fixture.handle.deps.recordsService;
      if (service) {
        const record = await fixture.handle.deps.extensionService.getProjectExtensionInstance(projectId, instanceId);
        const owner = { projectId, ownerId: record!.installedSource.extension_id };
        await service.registerKinds({ ...owner, kinds: { ticket: {} } });
        const records = service.forOwner(owner);
        await records.commit({
          operationId: "seed",
          edits: [{ id: "T-1", kind: "ticket", replace: { title: "Keep me" } }],
        });
        return async () => (await records.get("T-1"))?.value;
      }
      const storage = fixture.handle.deps.extensionStorageService!;
      const scope = {
        extension_instance_id: instanceId,
        scope_type: "project" as const,
        scope_id: projectId,
        collection: "tickets",
      };
      await storage.setCollectionItem({
        ...scope,
        item_id: "T-1",
        value_json: { title: "Keep me" },
        project_id: projectId,
      });
      return async () => (await storage.listCollection(scope))[0]?.value_json;
    };
    test("preserves user data without listing the removed extension as installed", async () => {
      const project = await fixture.createProject("Uninstall Keep Data");
      const { instanceId, installName, sourcePath, name, displayName } = await fixture.seedEnabledInstance(project.id);
      const readTicket = await seedTicket(project.id, instanceId);

      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions/${instanceId}`, {
        method: "DELETE",
      });
      expect(res.status).toBe(204);

      // Source files are gone (uninstalled) but the user's tickets and a disabled instance survive.
      expect(existsSync(sourcePath)).toBe(false);
      expect(await readTicket()).toEqual({ title: "Keep me" });
      const record = await fixture.handle.deps.extensionService.getProjectExtensionInstance(project.id, instanceId);
      expect(record?.instance.enabled).toBe(false);
      expect(await fixture.handle.deps.extensionService.getInstalledSource(installName)).not.toBeNull();

      const listRes = await fixture.app.request(`/v1/projects/${project.id}/extensions`);
      const list = await listRes.json();
      expect(list.extensions.find((entry: { id: string }) => entry.id === instanceId)).toBeUndefined();

      const restoredPath = createTestExtensionSource({
        extensionApiMode: fixture.handle.deps.extensionApiMode,
        root: fixture.pstHome,
        installName,
        name,
        displayName,
        version: "1.0.0",
      });
      const restored = await fixture.handle.deps.extensionService.syncInstalledSourceForProject({
        projectId: project.id,
        sourcePath: restoredPath,
        installName,
        extensionId: record!.installedSource.extension_id,
        name,
        displayName,
        manifest: record!.installedSource.manifest_json,
        version: "1.0.0",
      });
      expect(restored?.instance.id).toBe(instanceId);
      expect(restored?.instance.enabled).toBe(false);
      expect(await readTicket()).toEqual({ title: "Keep me" });
      const restoredList = await (await fixture.app.request(`/v1/projects/${project.id}/extensions`)).json();
      expect(restoredList.extensions).toContainEqual(expect.objectContaining({ id: instanceId, enabled: false }));
    });

    test("deletes user data and the instance when deleteUserData=true", async () => {
      const project = await fixture.createProject("Uninstall Drop Data");
      const { instanceId, installName, sourcePath } = await fixture.seedEnabledInstance(project.id);
      const readTicket = await seedTicket(project.id, instanceId);

      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions/${instanceId}?deleteUserData=true`, {
        method: "DELETE",
      });
      expect(res.status).toBe(204);

      expect(existsSync(sourcePath)).toBe(false);
      expect(await fixture.handle.deps.extensionService.getProjectExtensionInstance(project.id, instanceId)).toBeNull();
      expect(await readTicket()).toBeUndefined();
      expect(await fixture.handle.deps.extensionService.getInstalledSource(installName)).toBeNull();
    });

    test("returns 404 when the instance belongs to another project", async () => {
      const owner = await fixture.createProject("Uninstall Owner");
      const stranger = await fixture.createProject("Uninstall Stranger");
      const { instanceId } = await fixture.seedEnabledInstance(owner.id);

      const res = await fixture.app.request(`/v1/projects/${stranger.id}/extensions/${instanceId}`, {
        method: "DELETE",
      });
      expect(res.status).toBe(404);

      const listRes = await fixture.app.request(`/v1/projects/${owner.id}/extensions`);
      const list = await listRes.json();
      expect(list.extensions.find((entry: { id: string }) => entry.id === instanceId)).toBeDefined();
    });

    test("returns 404 for unknown instance id", async () => {
      const project = await fixture.createProject("Uninstall Missing");

      const res = await fixture.app.request(`/v1/projects/${project.id}/extensions/${crypto.randomUUID()}`, {
        method: "DELETE",
      });
      expect(res.status).toBe(404);
    });
  });
});
