import { expect, spyOn, test } from "bun:test";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInvocationScope } from "pstdio-extensions";
import { expectRejection } from "../../test-utils/expect-rejection";
import type { WorkspacesRouteDeps } from "./deps";
import {
  createWorkspaceProviderDirectory,
  removeInactiveWorkspaceProviderDirectory,
} from "./workspace-provider-directory";

test("directory cleanup excludes active invocations until their resource cleanup finishes", async () => {
  const root = await mkdtemp(join(tmpdir(), "provider-directory-lifetime-"));
  const previousHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = root;
  const input = { workspaceId: "workspace", projectId: "project", providerId: "provider" };
  const deps = {
    workspaceService: {
      get: async () => ({
        id: input.workspaceId,
        project_id: input.projectId,
        provider_id: input.providerId,
        provider_operation_id: "operation",
        provider_operation_kind: "delete",
        provider_ref_json: null,
      }),
    },
  } as unknown as WorkspacesRouteDeps;
  const scope = createInvocationScope({ logger: { info() {}, warn() {}, error() {} } });
  const release = Promise.withResolvers<void>();
  const cleanupStarted = Promise.withResolvers<void>();
  try {
    const directory = await createWorkspaceProviderDirectory(deps, input, scope)();
    await directory.files.writeText("owned.txt", "owned");
    scope.register(async () => {
      cleanupStarted.resolve();
      await release.promise;
    });
    // Implicit process cwd resolution reuses the same scope after child cleanup registered.
    await createWorkspaceProviderDirectory(deps, input, scope)();
    const closing = scope.close();
    await cleanupStarted.promise;
    await expectRejection(removeInactiveWorkspaceProviderDirectory(deps, input, "operation")).toThrow(/active/);
    expect(existsSync(directory.path)).toBe(true);
    release.resolve();
    await closing;
    await removeInactiveWorkspaceProviderDirectory(deps, input, "operation");
    expect(existsSync(directory.path)).toBe(false);
  } finally {
    release.resolve();
    await scope.close();
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    await rm(root, { recursive: true, force: true });
  }
});

test("workspace cleanup retries a late write and stops if ownership changes", async () => {
  const root = await mkdtemp(join(tmpdir(), "provider-directory-retry-"));
  const previousHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = root;
  const input = { workspaceId: "workspace", projectId: "project", providerId: "provider" };
  const workspace = { id: input.workspaceId, project_id: input.projectId, provider_id: input.providerId };
  const deps = { workspaceService: { get: async () => workspace } } as unknown as WorkspacesRouteDeps;
  const remove = fs.rm;
  try {
    const directory = await createWorkspaceProviderDirectory(deps, input)();
    let writer = "once";
    const deleting = spyOn(fs, "rm").mockImplementation(async (path, options) => {
      if (path !== directory.path || (writer === "once" && existsSync(join(directory.path, "late.txt"))))
        return remove(path, options);
      // A writer adds a file between the recursive sweep and the final rmdir.
      await fs.writeFile(join(directory.path, "late.txt"), "late");
      if (writer === "new-owner") workspace.project_id = "another-project";
      await fs.rmdir(directory.path);
    });
    try {
      await directory.remove();
      expect(existsSync(directory.path)).toBe(false);
      await fs.mkdir(directory.path);
      writer = "persistent";
      await expectRejection(directory.remove()).toMatchObject({ code: "ENOTEMPTY" });
      writer = "new-owner";
      await expectRejection(directory.remove()).toThrow(/does not own/);
      expect(await fs.readFile(join(directory.path, "late.txt"), "utf8")).toBe("late");
    } finally {
      deleting.mockRestore();
    }
  } finally {
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    await rm(root, { recursive: true, force: true });
  }
});

test("a retry cannot follow a redirected workspace root into another directory", async () => {
  const root = await mkdtemp(join(tmpdir(), "provider-directory-redirect-"));
  const previousHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = root;
  const input = { workspaceId: "workspace", projectId: "project", providerId: "provider" };
  const workspace = { id: input.workspaceId, project_id: input.projectId, provider_id: input.providerId };
  const deps = { workspaceService: { get: async () => workspace } } as unknown as WorkspacesRouteDeps;
  const remove = fs.rm;
  try {
    const directory = await createWorkspaceProviderDirectory(deps, input)();
    const outside = join(root, "outside", input.workspaceId);
    await fs.mkdir(outside, { recursive: true });
    await fs.writeFile(join(outside, "keep.txt"), "unrelated");
    await directory.files.writeText("late.txt", "late");
    const deleting = spyOn(fs, "rm").mockImplementation(async (path, options) => {
      if (path !== directory.path || existsSync(join(root, "previous"))) return remove(path, options);
      await fs.rename(join(root, "workspaces"), join(root, "previous"));
      await fs.symlink(join(root, "outside"), join(root, "workspaces"), "junction");
      await fs.rmdir(join(root, "previous", input.workspaceId));
    });
    try {
      await expectRejection(directory.remove()).toThrow(/owned directory/);
      expect(await fs.readFile(join(outside, "keep.txt"), "utf8")).toBe("unrelated");
    } finally {
      deleting.mockRestore();
    }
  } finally {
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    await rm(root, { recursive: true, force: true });
  }
});
