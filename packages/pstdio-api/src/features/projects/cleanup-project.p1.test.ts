import { describe, expect, mock, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestApp } from "../../test-utils/create-test-app";
import { expectRejection } from "../../test-utils/expect-rejection";
import { createWorkspaceAttachmentsApi, releaseWorkspaceAttachments } from "../workspaces/workspace-attachments-api";
import { ensureWorkspaceConfig } from "../workspaces/workspace-config";
import { remoteWorkspaceCapabilities } from "../workspaces/workspace-provider.test-fixture";
import { cleanupProjectArtifacts, evictProjectCopy } from "./cleanup-project";
import { prepareManagedProjectFolder } from "./managed-project-folder";

describe("cleanupProjectArtifacts", () => {
  test("retiring a default workspace reclaims its scratch and preserves the source and other projects", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "project-scratch-cleanup-")));
    const previous = process.env.PSTDIO_HOME;
    process.env.PSTDIO_HOME = home;
    const host = await createTestApp();
    try {
      const source = join(home, "source");
      await mkdir(source);
      const neighborSource = join(home, "neighbor");
      await mkdir(neighborSource);
      await writeFile(join(source, "document.txt"), "source");
      const project = await host.deps.projectService.create({ name: "Project" });
      const neighbor = await host.deps.projectService.create({ name: "Neighbor" });
      const workspace = await host.deps.workspaceService.ensureDefault({
        project_id: project.id,
        root_path: source,
        name: "Project folder",
      });
      const other = await host.deps.workspaceService.ensureDefault({
        project_id: neighbor.id,
        root_path: neighborSource,
        name: "Project folder",
      });
      const tools = createWorkspaceAttachmentsApi(host.deps, { projectId: project.id, extensionId: "example.tool" });
      const otherTools = createWorkspaceAttachmentsApi(host.deps, {
        projectId: neighbor.id,
        extensionId: "example.tool",
      });
      const entered = await tools.allocateScratch(workspace.id, { id: "test", label: "Test data" });
      const untouched = await otherTools.allocateScratch(other.id, { id: "test", label: "Other test data" });
      await writeFile(join(entered.path, "result.txt"), "scratch");
      await writeFile(join(untouched.path, "result.txt"), "other scratch");
      await expectRejection(tools.list(other.id)).toThrow("unavailable in this project");
      await host.deps.workspaceService.updateProviderProjection(other.id, { root_path: home });
      await expectRejection(otherTools.allocateScratch(other.id, { id: "inside", label: "Inside source" })).toThrow(
        "unavailable inside project sources",
      );

      await cleanupProjectArtifacts(host.deps, project.id, { removeProjectStorage: () => {} });

      await expectRejection(readFile(join(entered.path, "result.txt"), "utf8")).toThrow("ENOENT");
      expect(await readFile(join(source, "document.txt"), "utf8")).toBe("source");
      expect(await readFile(join(untouched.path, "result.txt"), "utf8")).toBe("other scratch");
    } finally {
      await host.close();
      if (previous === undefined) delete process.env.PSTDIO_HOME;
      else process.env.PSTDIO_HOME = previous;
      await rm(home, { recursive: true, force: true });
    }
  });

  test("routes scratch to its remote provider and retries its reclamation", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "remote-scratch-cleanup-")));
    const previous = process.env.PSTDIO_HOME;
    process.env.PSTDIO_HOME = home;
    const host = await createTestApp();
    try {
      const project = await host.deps.projectService.create({ name: "Remote project" });
      const created = await host.deps.workspaceService.create({
        project_id: project.id,
        shorthand_base: "REMOTE",
        provider_id: "example.remote",
        provider_state: "ready",
      });
      const providerRef = { version: 1, data: { target: "fixture" } };
      const workspace = (await host.deps.workspaceService.updateProviderProjection(created.id, {
        execution_kind: "remote",
        provider_ref_json: providerRef,
      }))!;
      const calls: string[] = [];
      const ready = () => ({
        state: "ready" as const,
        executionKind: "remote" as const,
        providerRef,
        capabilities: remoteWorkspaceCapabilities,
      });
      const deps = {
        ...host.deps,
        workspaceProviderRuntime: {
          find: async () => ({
            context: {} as never,
            provider: {
              id: "remote",
              label: "Remote",
              ref: { kind: "workspace-type" as const, id: "remote" },
              create: ready,
              resolve: ready,
              allocateScratch: (_ctx: unknown, { relativePath }: { relativePath: string }) => {
                calls.push(`allocate:${relativePath}`);
                return `/remote/${relativePath}`;
              },
              releaseScratch: (_ctx: unknown, { relativePath }: { relativePath: string }) => {
                calls.push(`release:${relativePath}`);
                if (calls.length === 2) throw new Error("Remote target unavailable.");
              },
            },
          }),
        },
      };
      const api = createWorkspaceAttachmentsApi(deps, { projectId: project.id, extensionId: "example.tool" });
      const relativePath = `scratch/${workspace.id}/files`;
      expect((await api.allocateScratch(workspace.id, { id: "files", label: "Files" })).path).toBe(
        `/remote/${relativePath}`,
      );
      await expectRejection(releaseWorkspaceAttachments(deps, workspace)).toThrow("Remote target unavailable");
      expect(await api.list(workspace.id)).toEqual([expect.objectContaining({ id: "files", cleanupFailed: true })]);
      await releaseWorkspaceAttachments(deps, workspace);
      expect(await api.list(workspace.id)).toEqual([]);
      expect(calls).toEqual([`allocate:${relativePath}`, `release:${relativePath}`, `release:${relativePath}`]);
    } finally {
      await host.close();
      if (previous === undefined) delete process.env.PSTDIO_HOME;
      else process.env.PSTDIO_HOME = previous;
      await rm(home, { recursive: true, force: true });
    }
  });

  test("preserves the folder binding when project storage cannot be removed", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "project-cleanup-")));
    const host = await createTestApp();
    try {
      const project = await host.deps.projectService.create({ name: "Cleanup" });
      const workspace = await host.deps.workspaceService.ensureDefault({
        project_id: project.id,
        root_path: root,
        name: "Project folder",
      });
      await ensureWorkspaceConfig(root, root, workspace.id, project.id, host.deps);
      const config = join(root, ".pstdio/config.json");
      const original = await readFile(config, "utf8");
      await expectRejection(
        cleanupProjectArtifacts(host.deps, project.id, {
          removeProjectStorage: () => {
            throw new Error("storage busy");
          },
        }),
      ).toThrow("storage busy");
      expect(await readFile(config, "utf8")).toBe(original);
    } finally {
      await host.close();
      await rm(root, { recursive: true, force: true });
    }
  });

  test("persists each released provider resource before project storage is removed", async () => {
    const order: string[] = [];
    const workspaces = [
      {
        id: "remote-1",
        provider_id: "example.remote",
        project_id: "project-1",
        is_default: false,
        root_path: null,
      },
      {
        id: "local-1",
        provider_id: "pstdio.worktree",
        project_id: "project-1",
        is_default: false,
        root_path: "/repo/.worktrees/local-1",
      },
      {
        id: "root-1",
        provider_id: "pstdio.root",
        project_id: "project-1",
        is_default: true,
        root_path: "/repo",
      },
    ];
    const deleteProviderWorkspace = mock(async (_deps: unknown, workspace: { id: string }) => {
      order.push(`provider:${workspace.id}`);
      return true;
    });

    await cleanupProjectArtifacts(
      {
        workspaceService: {
          listForProviderReconciliation: async () => workspaces,
          softDelete: async (id: string) => order.push(`deleted:${id}`),
        },
        workspaceMergeReceipts: { removeProject: async (id: string) => order.push(`receipts:${id}`) },
      } as never,
      "project-1",
      {
        deleteProviderWorkspace: deleteProviderWorkspace as never,
        removeProjectStorage: () => {
          order.push("storage");
        },
      },
    );

    expect(order).toEqual([
      "provider:remote-1",
      "deleted:remote-1",
      "provider:local-1",
      "deleted:local-1",
      "storage",
      "receipts:project-1",
    ]);
  });

  test("stops project deletion when a provider backing resource cannot be removed", async () => {
    const removeProjectStorage = mock(() => {});
    const softDelete = mock(async () => {});

    await expectRejection(
      cleanupProjectArtifacts(
        {
          workspaceService: {
            listForProviderReconciliation: async () => [
              {
                id: "local-1",
                provider_id: "pstdio.worktree",
                project_id: "project-1",
                is_default: false,
                root_path: "/repo/.worktrees/local-1",
              },
            ],
            softDelete,
          },
        } as never,
        "project-1",
        {
          deleteProviderWorkspace: mock(async () => false) as never,
          removeProjectStorage,
        },
      ),
    ).toThrow("Workspace backing resource could not be removed: local-1");
    expect(softDelete).not.toHaveBeenCalled();
    expect(removeProjectStorage).not.toHaveBeenCalled();
  });
});

test("an interrupted unbound creation stops eviction before project artifacts or secrets are deleted", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "project-creation-eviction-")));
  const previous = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = root;
  const host = await createTestApp();
  const effects: string[] = [];
  const storage = spyOn(host.deps.fileService, "removeProjectStorage").mockImplementation(async () => {
    effects.push("storage");
  });
  const bytes = spyOn(host.deps.fileService, "removeOwnedBytes").mockImplementation(async () => {
    effects.push("bytes");
  });
  const assets = spyOn(host.deps.assetTransferService, "removeProjectBytes").mockImplementation(async () => {
    effects.push("assets");
  });
  const secrets = spyOn(host.deps.extensionConnectionService, "prepareProjectRemoval").mockImplementation(async () => {
    effects.push("secrets");
    return async () => {};
  });
  try {
    const project = await host.deps.projectService.create({ name: "Interrupted creation" });
    await prepareManagedProjectFolder(project.id);
    await expectRejection(evictProjectCopy(host.deps, project.id)).toThrow("incomplete");
    expect(effects).toEqual([]);
    expect(await host.deps.projectService.get(project.id)).toBeDefined();
  } finally {
    storage.mockRestore();
    bytes.mockRestore();
    assets.mockRestore();
    secrets.mockRestore();
    await host.close();
    if (previous === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previous;
    await rm(root, { recursive: true, force: true });
  }
});

test("local project eviction cleans secrets only after their project row is deleted", async () => {
  const host = await createTestApp();
  const project = await host.deps.projectService.create({ name: "Project with credentials" });
  let deleted = false;
  const originalDelete = host.deps.projectService.delete;
  const remove = spyOn(host.deps.projectService, "delete")
    .mockRejectedValueOnce(new Error("project deletion failed"))
    .mockImplementation(async (id) => {
      deleted = await originalDelete(id);
      return deleted;
    });
  const cleanup = mock(async () => {
    expect(deleted).toBe(true);
  });
  const secrets = spyOn(host.deps.extensionConnectionService, "prepareProjectRemoval").mockResolvedValue(cleanup);
  try {
    await expectRejection(evictProjectCopy(host.deps, project.id)).toThrow("project deletion failed");
    expect(cleanup).not.toHaveBeenCalled();
    await evictProjectCopy(host.deps, project.id);
    expect(cleanup).toHaveBeenCalledTimes(1);
  } finally {
    remove.mockRestore();
    secrets.mockRestore();
    await host.close();
  }
});
