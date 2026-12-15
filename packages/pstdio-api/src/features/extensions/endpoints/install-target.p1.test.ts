import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { installFixture } from "./install-extension.fixture";

const fixture = installFixture();
const { createProject, extensionFiles, addFolder } = fixture;
test("folder review detects edits while a replacement is awaiting approval", async () => {
  const project = await createProject("Review Project");
  const name = "reviewed";
  const response = await addFolder(project.id, name, extensionFiles(name));
  expect(response.status).toBe(201);
  const inspect = () =>
    fixture.handle.app.request(`/v1/projects/${project.id}/extensions/install-target`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "test.reviewed", scope: "repo", installName: name }),
    });
  const approval = await inspect();
  expect(approval.status).toBe(200);
  const previous = await approval.json();
  expect(previous.existing.id).toBe("test.reviewed");
  const entry = join(project.repoPath, ".pstdio/extensions", name, "extension.ts");
  await Bun.write(entry, "export default {commands:[]};");
  const replace = (expectedTarget: string) =>
    addFolder(project.id, name, extensionFiles(name), {
      force: "true",
      expectedTarget,
      expectedId: "test.reviewed",
      expectedScope: "repo",
    });
  const rejected = await replace(previous.existing.expectedTarget);
  expect(rejected.status).toBe(409);
  expect(readFileSync(entry, "utf8")).toContain("commands:[]");
  const next = await (await inspect()).json();
  expect(next.existing.localEdits).toBe("present");
  expect((await replace(next.existing.expectedTarget)).status).toBe(201);
});

test("switching to another folder requires approval of the provider it disables", async () => {
  const project = await createProject("Switch provider");
  const name = "bookmarks";
  expect((await addFolder(project.id, name, extensionFiles(name))).status).toBe(201);
  const inspect = await fixture.handle.app.request(`/v1/projects/${project.id}/extensions/install-target`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: "test.bookmarks", installName: "test.bookmarks", scope: "repo" }),
  });
  const target = await inspect.json();
  expect(target.existing.switchOnly).toBe(true);
  expect(target.existing.affectedProjects).toEqual(["Switch provider"]);
  const install = (approval: Record<string, string>) =>
    addFolder(project.id, "test.bookmarks", extensionFiles(name), {
      installName: "test.bookmarks",
      expectedId: "test.bookmarks",
      ...approval,
    });
  const conflict = await install({});
  expect(conflict.status).toBe(409);
  expect((await conflict.json()).details.existing.expectedTarget).toBe(target.existing.expectedTarget);
  expect((await install({ force: "true", expectedTarget: target.existing.expectedTarget })).status).toBe(201);
  expect(existsSync(join(project.repoPath, ".pstdio/extensions/bookmarks/extension.ts"))).toBe(true);
});

test("rejects a host folder whose code changed after inspection", async () => {
  const project = await createProject("Approve source");
  const path = join(fixture.tempRoot, "chosen");
  const files = extensionFiles("chosen");
  for (const [name, content] of Object.entries(files)) await Bun.write(join(path, name), content);
  const post = (route: string, data: unknown) =>
    fixture.handle.app.request(`/v1/projects/${project.id}/extensions/${route}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  const target = await (await post("install-target", { hostFolder: path })).json();
  expect(target.expectedSource).toMatch(/^[a-f0-9]{64}$/);
  await Bun.write(join(path, "extension.ts"), "throw new Error('never run')");
  const denied = await post("install", {
    source: { kind: "host-folder", path },
    expectedId: target.id,
    expectedScope: target.scope,
    expectedSource: target.expectedSource,
  });
  expect(denied.status).toBe(409);
  expect((await denied.json()).code).toBe("extension_source_changed");
});

test("denied project access fails before Git is invoked", async () => {
  const project = await createProject("Denied access");
  const original = fixture.handle.deps.accountService.readManagedProjectPolicy;
  fixture.handle.deps.accountService.readManagedProjectPolicy = async () => {
    throw new Error("Denied");
  };
  try {
    const response = await fixture.handle.app.request(`/v1/projects/${project.id}/extensions/inspect-github`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://github.com/acme/demo" }),
    });
    expect(response.status).toBe(403);
    expect((await response.json()).code).toBe("extension_access_denied");
  } finally {
    fixture.handle.deps.accountService.readManagedProjectPolicy = original;
  }
});

test("an intervening shared-project attachment invalidates approval at registration", async () => {
  const name = "shared";
  const project = await createProject("First");
  const other = await createProject("Second");
  const files = extensionFiles(name);
  expect((await addFolder(project.id, name, files)).status).toBe(201);
  const inspect = async () =>
    (
      await fixture.handle.app.request(`/v1/projects/${project.id}/extensions/install-target`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "test.shared", installName: name, scope: "repo" }),
      })
    ).json();
  const { existing } = await inspect();
  expect(existing.affectedProjects).toEqual(["First"]);
  const service = fixture.handle.deps.extensionService;
  const original = service.enableInstalledSourceForProject;
  const [{ installedSource }] = await service.listProjectExtensionInstances(project.id);
  service.enableInstalledSourceForProject = async (input, ...options) => {
    await service.attachRegisteredSourceForProject({ projectId: other.id, installedSourceId: installedSource.id });
    return original(input, ...options);
  };
  try {
    const result = await addFolder(project.id, name, files, {
      expectedId: "test.shared",
      force: "true",
      expectedTarget: existing.expectedTarget,
    });
    expect(result.status).toBe(409);
    expect((await inspect()).existing.affectedProjects.sort()).toEqual(["First", "Second"]);
  } finally {
    service.enableInstalledSourceForProject = original;
  }
});

test("a new repo install fails closed when the workspace moves before activation", async () => {
  const project = await createProject("Moving workspace");
  const { extensionService, workspaceService } = fixture.handle.deps;
  const enable = extensionService.enableInstalledSourceForProject;
  const get = workspaceService.getDefault;
  extensionService.enableInstalledSourceForProject = async (input, ...options) => {
    workspaceService.getDefault = async (...args) => {
      const current = await get(...args);
      return current && { ...current, root_path: join(project.repoPath, "moved") };
    };
    return enable(input, ...options);
  };
  try {
    const response = await addFolder(project.id, "moving", extensionFiles("moving"), { expectedId: "test.moving" });
    expect(response.status).toBe(409);
    expect(existsSync(join(project.repoPath, ".pstdio/extensions/moving"))).toBe(false);
  } finally {
    extensionService.enableInstalledSourceForProject = enable;
    workspaceService.getDefault = get;
  }
});
