import { describe, expect, mock, spyOn } from "bun:test";
import { Buffer } from "node:buffer";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import { savedViewsKind } from "@pstdio/sdk/extensions";
import { createTextReplica } from "pst-sync/text";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { enableGitWorkspaceProvider } from "../../../test-utils/git-workspace-provider.fixture";
import { testProjectHome, testSqliteProjectHome } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import type { AppBindings } from "../../../types";
import { fireExtensionEvent, fireExtensionEventAsync } from "../../extensions/extension-event-runtime";
import { hashExtensionSource, loadExtensionSource } from "../../extensions/extension-runtime";
import { syncRepoExtensionsForProjectFolder } from "../../extensions/repo-extensions";
import { createTestExtensionSource } from "../../extensions/test-utils/create-test-extension-source";
import { legacyStorage } from "../../legacy-storage";
import { provisionProjectWorkspaces } from "../../workspaces/provision-coordinator";
import { ensureWorkspaceConfig } from "../../workspaces/workspace-config";
import { removeProjectHandler, removeProjectRoute } from "./remove-project";

let app: OpenAPIHono<AppBindings>;
let appHandle: EndpointApp;
let tempRoot: string;
const removalTest = (name: string, run: () => Promise<void>) =>
  testProjectHome(name, async ({ root, open }) => {
    tempRoot = root;
    appHandle = await open();
    app = appHandle.app;
    try {
      await appHandle.startupSettled;
      await run();
    } finally {
      await appHandle.close();
    }
  });

const createGitRepo = (name: string) => {
  const repoRoot = join(tempRoot, name);
  mkdirSync(repoRoot, { recursive: true });
  execSync("git init", { cwd: repoRoot, stdio: "pipe" });
  execSync('git config user.email "test@test.com"', { cwd: repoRoot, stdio: "pipe" });
  execSync('git config user.name "Test"', { cwd: repoRoot, stdio: "pipe" });
  writeFileSync(join(repoRoot, "README.md"), "# test\n");
  execSync("git add README.md", { cwd: repoRoot, stdio: "pipe" });
  execSync('git commit -m "init"', { cwd: repoRoot, stdio: "pipe" });
  return repoRoot;
};

const createProject = async (name: string, path?: string) => {
  const res = await app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(
      path
        ? { name, initial_workspace: { provider_id: "pstdio.root", params: { path } } }
        : folderProjectInput({ name }),
    ),
  });
  const project = (await res.json()) as { id: string; name: string; shorthand: string };
  if (path) await enableGitWorkspaceProvider(appHandle, project.id);
  return project;
};

describe("DELETE /v1/projects/:id", () => {
  removalTest("returns 404 for non-existent project", async () => {
    const res = await app.request("/v1/projects/nonexistent", {
      method: "DELETE",
    });
    expect(res.status).toBe(404);

    const body = await res.json();
    expect(body.error).toBe("Project not found");
  });

  removalTest("hard-deletes an existing project", async () => {
    const project = await createProject("delete-me");

    const res = await app.request(`/v1/projects/${project.id}`, {
      method: "DELETE",
    });
    expect(res.status).toBe(204);

    const getRes = await app.request(`/v1/projects/${project.id}`);
    expect(getRes.status).toBe(404);
  });

  removalTest("deleting a local project waits for the owner to settle device-local private data", async () => {
    const project = await createProject("private-notes");
    const privateData = appHandle.deps.accountService.privateData;
    await privateData.storage(project.id, "example.private").write("notes", "private notes");

    expect((await app.request(`/v1/projects/${project.id}`, { method: "DELETE" })).status).toBe(409);
    expect(await privateData.storage(project.id, "example.private").read("notes")).toBe("private notes");
    await privateData.delete(project.id, true);
    expect((await app.request(`/v1/projects/${project.id}`, { method: "DELETE" })).status).toBe(204);
  });

  removalTest("removes the folder config even while provisioning for the project is still writing it", async () => {
    const project = await createProject("provisioning-race");
    const folder = (await appHandle.deps.workspaceService.getDefault(project.id))?.root_path;
    if (!folder) throw new Error("The project has no folder.");
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    // Startup re-provisions every project in the background; hold that pass inside its config write.
    const provisioning = provisionProjectWorkspaces(appHandle.deps, project.id, {
      fireProvision: fireExtensionEvent,
      fireReadyAsync: fireExtensionEventAsync,
      ensureConfig: async (...args) => {
        entered.resolve();
        await release.promise;
        return ensureWorkspaceConfig(...args);
      },
    });
    await entered.promise;

    const deleting = Promise.resolve(app.request(`/v1/projects/${project.id}`, { method: "DELETE" }));
    // A delete that does not wait for provisioning finishes in this time and is then overwritten.
    await Bun.sleep(50);
    release.resolve();

    expect((await deleting).status).toBe(204);
    await provisioning;
    expect(existsSync(join(folder, ".pstdio", "config.json"))).toBe(false);
  });

  removalTest("hard-deleted project is excluded from list", async () => {
    const project = await createProject("hard-delete-list");

    await app.request(`/v1/projects/${project.id}`, { method: "DELETE" });

    const listRes = await app.request("/v1/projects/query");
    const projects = (await listRes.json()).items as { id: string }[];
    const ids = projects.map((p) => p.id);
    expect(ids).not.toContain(project.id);
  });

  removalTest("returns 404 when deleting an already deleted project", async () => {
    const project = await createProject("double-delete");

    await app.request(`/v1/projects/${project.id}`, { method: "DELETE" });

    const res = await app.request(`/v1/projects/${project.id}`, { method: "DELETE" });
    expect(res.status).toBe(404);
  });

  removalTest("keeps connection credentials when project deletion fails", async () => {
    const project = await createProject("failed-delete");
    const originalDelete = appHandle.deps.projectService.delete;
    const originalPrepareConnectionRemoval = appHandle.deps.extensionConnectionService.prepareProjectRemoval;
    const removeConnectionSecrets = mock(async () => {});
    appHandle.deps.projectService.delete = async () => {
      throw new Error("project deletion failed");
    };
    appHandle.deps.extensionConnectionService.prepareProjectRemoval = async () => removeConnectionSecrets;

    try {
      const res = await app.request(`/v1/projects/${project.id}`, { method: "DELETE" });

      expect(res.status).toBe(500);
      expect(removeConnectionSecrets).not.toHaveBeenCalled();
      expect((await app.request(`/v1/projects/${project.id}`)).status).toBe(200);
    } finally {
      appHandle.deps.projectService.delete = originalDelete;
      appHandle.deps.extensionConnectionService.prepareProjectRemoval = originalPrepareConnectionRemoval;
    }
  });

  removalTest("keeps a committed project deletion successful when secret cleanup must retry", async () => {
    const project = await createProject("cleanup-retry");
    const originalPrepareConnectionRemoval = appHandle.deps.extensionConnectionService.prepareProjectRemoval;
    appHandle.deps.extensionConnectionService.prepareProjectRemoval = async () => async () => {
      throw new Error("secret cleanup failed");
    };

    try {
      const res = await app.request(`/v1/projects/${project.id}`, { method: "DELETE" });

      expect(res.status).toBe(204);
      expect((await app.request(`/v1/projects/${project.id}`)).status).toBe(404);
    } finally {
      appHandle.deps.extensionConnectionService.prepareProjectRemoval = originalPrepareConnectionRemoval;
    }
  });

  removalTest("removes the project's owned file bytes on disk", async () => {
    const project = await createProject("file-cleanup");
    const file = await appHandle.deps.fileService.upload({
      project_id: project.id,
      file_name: "test.txt",
      file_kind: "extension",
      data: Buffer.from("hello"),
      mime_type: "text/plain",
    });

    expect(existsSync(file.storage_path)).toBe(true);

    const response = await app.request(`/v1/projects/${project.id}`, { method: "DELETE" });

    expect(response.status).toBe(204);
    expect(existsSync(file.storage_path)).toBe(false);
  });

  removalTest(
    "uninstalls extensions found only in the project's folder and keeps extensions other projects use",
    async () => {
      const project = await createProject("folder-extensions");
      const other = await createProject("folder-extensions-neighbor");
      const folder = (await appHandle.deps.workspaceService.getDefault(project.id))!.root_path!;
      const source = (installName: string, root: string) =>
        createTestExtensionSource({
          extensionApiMode: appHandle.deps.extensionApiMode,
          displayName: installName,
          installName,
          name: installName,
          root,
        });
      const enable = async (projectId: string, sourcePath: string, installName: string) => {
        const loaded = await loadExtensionSource(sourcePath, { extensionApiMode: appHandle.deps.extensionApiMode });
        await appHandle.deps.extensionService.enableInstalledSourceForProject({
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
      };
      const local = source("folder-lab", join(folder, ".pstdio"));
      const borrowed = source("borrowed-lab", join(folder, ".pstdio"));
      await syncRepoExtensionsForProjectFolder({ ...appHandle.deps, projectId: project.id });
      await enable(other.id, borrowed, "borrowed-lab");
      const shared = source("shared-lab", join(tempRoot, "shared-extensions"));
      await enable(project.id, shared, "shared-lab");
      const installedPaths = async () =>
        (await appHandle.deps.installedExtensionSourcesService.list()).map((row) => row.source_path);
      expect(await installedPaths()).toEqual(expect.arrayContaining([local, borrowed, shared]));

      const response = await app.request(`/v1/projects/${project.id}`, { method: "DELETE" });

      expect(response.status).toBe(204);
      const remaining = await installedPaths();
      expect(remaining).not.toContain(local);
      expect(remaining).toEqual(expect.arrayContaining([borrowed, shared]));
      expect(existsSync(local)).toBe(true);
    },
  );

  removalTest("removes worktree directories on disk", async () => {
    const repoRoot = createGitRepo("worktree-cleanup-repo");
    const project = await createProject("worktree-cleanup", repoRoot);

    const workspaceRes = await app.request("/v1/workspaces", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project_id: project.id, provider_id: "pstdio.worktree" }),
    });
    expect(workspaceRes.status).toBe(201);
    const workspace = (await workspaceRes.json()) as { root_path: string | null };
    const worktreePath = workspace.root_path;

    expect(worktreePath).toBeTruthy();
    expect(existsSync(worktreePath!)).toBe(true);

    const removed = await app.request(`/v1/projects/${project.id}`, { method: "DELETE" });
    expect(removed.status, await removed.text()).toBe(204);

    expect(existsSync(worktreePath!)).toBe(false);
    expect(existsSync(join(repoRoot, "README.md"))).toBe(true);
  });
});

const removeWithRecordsEditor = async (target: { projectId: string; fileRendererId: string }, folder: string) => {
  const work = appHandle.deps.projectService.work;
  const native = appHandle.deps.nativeDocuments;
  const opened = await native.open(target);
  const address = { projectId: target.projectId, roomId: opened.roomId, documentKey: opened.documentKey };
  const replica = createTextReplica({ ...opened, sourceState: undefined });
  try {
    replica.text.insert(0, "Hello ");
    await native.submit({ ...address, update: replica.capture().update! });
    expect(await Bun.file(join(folder, "notes.txt")).text()).toBe("Hello Saved Markdown.");
    let closed = false;
    const stop = await native.watch(
      address,
      () => {},
      () => {
        closed = true;
      },
    );
    // The Records editor cancels an admitted open when the project is
    // suspended. The existing session still has to close before deletion.
    const records = appHandle.deps.recordsService!;
    const nativeField = records.nativeField;
    const entered = Promise.withResolvers<void>();
    const releaseSnapshot = Promise.withResolvers<void>();
    const cleanupEntered = Promise.withResolvers<void>();
    const held = spyOn(records, "nativeField").mockImplementation(async (...args) => {
      const field = await nativeField(...args);
      entered.resolve();
      await releaseSnapshot.promise;
      return field;
    });
    const forget = work.own(target.projectId, async () => cleanupEntered.resolve());
    const opening = native.open(target);
    let deleting: Promise<Response> | undefined;
    try {
      await Promise.race([
        entered.promise,
        opening.then(() => {
          throw new Error("Records snapshot was not held");
        }),
      ]);
      deleting = Promise.resolve(app.request(`/v1/projects/${target.projectId}`, { method: "DELETE" }));
      await cleanupEntered.promise;
      releaseSnapshot.resolve();
      await expect(opening).rejects.toThrow();
      expect((await deleting).status).toBe(204);
      expect(closed).toBe(true);
      await expect(native.snapshot(address)).rejects.toThrow();
      expect(await Bun.file(join(folder, "notes.txt")).text()).toBe("Hello Saved Markdown.");
    } finally {
      releaseSnapshot.resolve();
      await Promise.allSettled([opening, deleting]);
      held.mockRestore();
      forget();
      stop();
    }
  } finally {
    replica.dispose();
  }
};

describe("project work teardown", () => {
  removalTest("joins admitted work before acquiring the instruction removal boundary", async () => {
    const project = await createProject("instruction-removal-order");
    const work = appHandle.deps.projectService.work;
    const ready = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    let joined = false;
    const admitted = work.run(project.id, async (signal) => {
      signal.addEventListener("abort", () => finish.resolve(), { once: true });
      ready.resolve();
      await finish.promise;
      joined = true;
    });
    const files = appHandle.deps.assetTransferService;
    const original = files.withProjectRemoval;
    files.withProjectRemoval = (...args) => {
      expect(joined).toBe(true);
      return original(...args);
    };
    try {
      await ready.promise;
      const response = await app.request(`/v1/projects/${project.id}`, { method: "DELETE" });
      expect(response.status).toBe(204);
      expect(await appHandle.deps.projectService.get(project.id)).toBeNull();
    } finally {
      files.withProjectRemoval = original;
      finish.resolve();
      await admitted;
    }
  });

  removalTest("joins admitted file writes and owned resources before deleting the project", async () => {
    const project = await createProject("admitted-work");
    const work = appHandle.deps.projectService.work;
    const entered = Promise.withResolvers<string>();
    const cancelled = Promise.withResolvers<void>();
    const releaseWriter = Promise.withResolvers<void>();
    const resourceClosing = Promise.withResolvers<void>();
    const releaseResource = Promise.withResolvers<void>();
    const forgetResource = work.own(project.id, async () => {
      resourceClosing.resolve();
      await releaseResource.promise;
    });
    const writing = work.run(project.id, async (signal) => {
      signal.addEventListener("abort", () => cancelled.resolve(), { once: true });
      return appHandle.deps.fileService.upload(
        { project_id: project.id, file_name: "admitted.txt", file_kind: "attachment", data: Buffer.from("joined") },
        async (file) => {
          entered.resolve(file.storage_path);
          await releaseWriter.promise;
        },
      );
    });
    const path = await entered.promise;
    const deleting = Promise.resolve(app.request(`/v1/projects/${project.id}`, { method: "DELETE" }));
    try {
      expect(await Promise.race([cancelled.promise.then(() => "suspended"), deleting.then(() => "deleted")])).toBe(
        "suspended",
      );
      await resourceClosing.promise;
      expect((await appHandle.deps.projectService.get(project.id))?.id).toBe(project.id);
      expect(existsSync(path)).toBe(true);
      await expect(work.run(project.id, async () => {})).rejects.toThrow("removing its copy");
      releaseWriter.resolve();
      await writing;
      expect((await appHandle.deps.projectService.get(project.id))?.id).toBe(project.id);
      expect(existsSync(path)).toBe(true);
      releaseResource.resolve();
      expect((await deleting).status).toBe(204);
      expect(await appHandle.deps.projectService.get(project.id)).toBeNull();
      expect(existsSync(path)).toBe(false);
      expect(work.blocked(project.id)).toBe(false);
    } finally {
      releaseWriter.resolve();
      releaseResource.resolve();
      await Promise.allSettled([writing, deleting]);
      forgetResource();
    }
  });

  removalTest("failed owned cleanup preserves project rows and bytes and releases admission for retry", async () => {
    const project = await createProject("failed-owner-cleanup");
    const work = appHandle.deps.projectService.work;
    const file = await appHandle.deps.fileService.upload({
      project_id: project.id,
      file_name: "retained.txt",
      file_kind: "attachment",
      data: Buffer.from("retained"),
    });
    const forget = work.own(project.id, async () => {
      throw new Error("owner cleanup failed");
    });
    try {
      expect((await app.request(`/v1/projects/${project.id}`, { method: "DELETE" })).status).toBe(500);
      expect((await appHandle.deps.projectService.get(project.id))?.id).toBe(project.id);
      expect(existsSync(file.storage_path)).toBe(true);
      expect(work.blocked(project.id)).toBe(false);
    } finally {
      forget();
    }
    expect((await app.request(`/v1/projects/${project.id}`, { method: "DELETE" })).status).toBe(204);
    expect(existsSync(file.storage_path)).toBe(false);
  });

  removalTest("removes a Native room whose admitted open finishes during project deletion", async () => {
    const project = await createProject("native-during-delete");
    const folder = (await appHandle.deps.workspaceService.getDefault(project.id))!.root_path!;
    writeFileSync(join(folder, "notes.txt"), "Saved Markdown.");
    const sourcePath = createTestExtensionSource({
      extensionApiMode: appHandle.deps.extensionApiMode,
      root: tempRoot,
      name: "native-delete",
      installName: "native-delete",
      displayName: "Native deletion",
    });
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `export default { views: [{
      id: "document", ref: { kind: "view", id: "document" }, title: "Document", body: {
        kind: "file", load: async (ctx) => ({
          documentSource: { kind: "workspace", path: "notes.txt" },
          content: await ctx.workspaceFiles.readText("notes.txt"), fileName: "notes.md"
        }),
        save: async (ctx, input) => { await ctx.workspaceFiles.writeText("notes.txt", input.content); }
      }
    }] };`,
    );
    const source = await loadExtensionSource(sourcePath, { extensionApiMode: appHandle.deps.extensionApiMode });
    await appHandle.deps.extensionService.enableInstalledSourceForProject({
      displayName: source.metadata.displayName,
      extensionId: source.metadata.id,
      installName: "native-delete",
      manifest: source.manifest,
      name: source.metadata.name,
      projectId: project.id,
      sourceHash: hashExtensionSource(sourcePath),
      sourcePath,
      version: source.metadata.version ?? null,
    });
    const work = appHandle.deps.projectService.work;
    const native = appHandle.deps.nativeDocuments;
    if (appHandle.deps.extensionApiMode.storage === "records") {
      const target = { projectId: project.id, fileRendererId: `${source.metadata.id}.view.document` };
      return removeWithRecordsEditor(target, folder);
    }
    const rooms = legacyStorage(appHandle.deps).nativeRooms;
    const entered = Promise.withResolvers<void>();
    const releaseSnapshot = Promise.withResolvers<void>();
    const cleanupEntered = Promise.withResolvers<void>();
    const releaseCleanup = Promise.withResolvers<void>();
    const receive = rooms.receive;
    const held = spyOn(rooms, "receive").mockImplementation(async (...args) => {
      const result = await receive(...args);
      entered.resolve();
      await releaseSnapshot.promise;
      return result;
    });
    const forget = work.own(project.id, async () => {
      cleanupEntered.resolve();
      await releaseCleanup.promise;
    });
    const opening = native.open({ projectId: project.id, fileRendererId: `${source.metadata.id}.view.document` });
    let deleting: Promise<Response> | undefined;
    try {
      await Promise.race([
        entered.promise,
        opening.then(() => {
          throw new Error("Native snapshot was not held");
        }),
      ]);
      deleting = Promise.resolve(app.request(`/v1/projects/${project.id}`, { method: "DELETE" }));
      await cleanupEntered.promise;
      releaseSnapshot.resolve();
      const opened = await opening;
      expect(native.sources.current(opened.owner)).toHaveLength(1);
      releaseCleanup.resolve();
      expect((await deleting).status).toBe(204);
      expect(native.sources.current(opened.owner)).toEqual([]);
    } finally {
      releaseSnapshot.resolve();
      releaseCleanup.resolve();
      await Promise.allSettled([opening, deleting]);
      held.mockRestore();
      forget();
    }
  });
});

removalTest("deletes a project after its Git workspace was deleted through a symlinked home", async () => {
  const home = join(tempRoot, "deleted-home");
  const alias = join(tempRoot, "deleted-home-alias");
  mkdirSync(home);
  symlinkSync(home, alias, "junction");
  const previousHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = alias;
  try {
    const repoRoot = createGitRepo("deleted-worktree-repo");
    const project = await createProject("deleted-worktree", repoRoot);
    const created = await app.request("/v1/workspaces", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project_id: project.id, provider_id: "pstdio.worktree" }),
    });
    expect(created.status).toBe(201);
    const workspace = await created.json();
    expect((await app.request(`/v1/workspaces/${workspace.id}`, { method: "DELETE" })).status).toBe(200);
    expect(existsSync(workspace.root_path)).toBe(false);
    expect((await app.request(`/v1/projects/${project.id}`, { method: "DELETE" })).status).toBe(204);
    expect(existsSync(join(repoRoot, "README.md"))).toBe(true);
    expect((await app.request(`/v1/projects/${project.id}`)).status).toBe(404);
  } finally {
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
  }
});

removalTest("a cloud project is not deleted from one device while the account syncs it", async () => {
  const project = await appHandle.deps.projectService.create({ name: "Cloud notes" });
  const accountService = {
    ...appHandle.deps.accountService,
    status: async () => ({
      login: { managerOrigin: "https://accounts.example.test", relayOrigin: "", accountId: "a", deviceId: "d" },
      cloudProjects: [project.id],
      cloudProjectsLoaded: true,
      features: { relay: true },
    }),
  };
  const routes = new OpenAPIHono<AppBindings>();
  routes.openapi(removeProjectRoute, removeProjectHandler({ ...appHandle.deps, accountService }));

  const response = await routes.request(`/projects/${project.id}`, { method: "DELETE" });

  // The next account refresh would bring it back. Making it local first applies to every device.
  expect(response.status).toBe(409);
  expect(await appHandle.deps.projectService.get(project.id)).not.toBeNull();
});

removalTest("an offline team copy cannot bypass Cloud's local removal checks", async () => {
  const project = await appHandle.deps.projectService.create({ name: "Team notes" });
  const accountService = {
    ...appHandle.deps.accountService,
    status: async () => ({
      login: null,
      cloudProjects: [],
      cloudProjectsLoaded: true,
      features: null,
      teamProjectOwners: { [project.id]: "team-account" },
    }),
  };
  const routes = new OpenAPIHono<AppBindings>();
  routes.openapi(removeProjectRoute, removeProjectHandler({ ...appHandle.deps, accountService }));
  expect((await routes.request(`/projects/${project.id}`, { method: "DELETE" })).status).toBe(409);
  expect(await appHandle.deps.projectService.get(project.id)).not.toBeNull();
});

testSqliteProjectHome("deleting a project with saved views works while another project is frozen", async ({ open }) => {
  const host = await open();
  try {
    await host.startupSettled;
    const { projectService, recordsService } = host.deps;
    const create = async (name: string) => {
      const { id } = await projectService.create({ name });
      await recordsService!.registerKinds({
        projectId: id,
        ownerId: "example.boards",
        kinds: { "saved-view": savedViewsKind },
      });
      return id;
    };
    const frozen = await create("Already removing");
    const target = await create("Delete this");
    projectService.work.freeze(frozen);
    try {
      expect((await host.deps.syncService.getFullState()).projects).toContainEqual(
        expect.objectContaining({ id: target }),
      );
      const response = await host.app.request(`/v1/projects/${target}`, { method: "DELETE" });
      expect(response.status, await response.text()).toBe(204);
      expect(await projectService.get(target)).toBeNull();
      expect(projectService.work.blocked(frozen)).toBe(true);
      expect(await projectService.get(frozen)).not.toBeNull();
    } finally {
      projectService.work.release(frozen);
    }
  } finally {
    await host.close();
  }
});
