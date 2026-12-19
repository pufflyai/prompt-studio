import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { folderWorkspaceCapabilities } from "pstdio-db";
import { apiLogger } from "../../lib/logger";
import { createProjectWork } from "../../services/project-work";
import { createTestDocumentStorage } from "../../test-utils/create-test-document-storage";
import { createTestExtensionProcessOwners } from "../../test-utils/create-test-extension-process-owners";
import { createTestLocalAccount } from "../../test-utils/create-test-local-account";
import { expectRejection } from "../../test-utils/expect-rejection";
import { EventBus } from "../sync/event-bus";
import { fireExtensionEvent } from "./extension-event-runtime";
import { createProjectExtensionRuntimeCatalog } from "./project-extension-runtime-catalog";

const tempRoots: string[] = [];
const processOwners: ReturnType<typeof createTestExtensionProcessOwners>[] = [];

const withRuntimeCatalog = <
  T extends {
    extensionService: { listEnabledSourcesForProject: Parameters<typeof createTestExtensionProcessOwners>[0] };
    projectService: object;
    workspaceService: object;
  },
>(
  deps: T,
) => {
  const extensionProcessOwners = createTestExtensionProcessOwners(deps.extensionService.listEnabledSourcesForProject);
  processOwners.push(extensionProcessOwners);
  return {
    ...deps,
    accountService: createTestLocalAccount(),
    projectService: { ...deps.projectService, work: createProjectWork() },
    eventBus: new EventBus(),
    extensionApiMode: legacyExtensionApi,
    extensionProcessOwners,
    extensionRuntimeCatalog: createProjectExtensionRuntimeCatalog({
      extensionService: deps.extensionService as never,
      projectService: deps.projectService as never,
      workspaceService: deps.workspaceService as never,
    }),
  };
};

afterEach(async () => {
  await Promise.all(processOwners.splice(0).map((owner) => owner.dispose()));
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

const writeExtension = (
  hookSource = `
    {
      id: "remember-worktree",
      ref: { kind: "hook", id: "remember-worktree" },
      event: { extensionId: "pstdio", kind: "event", id: "workspace.provision" },
      async run(ctx, event) {
        await ctx.workspaceFiles.writeText("provisioned.txt", "ready");
        await ctx.storage.set("last-worktree", event.workspaceDir);
        await ctx.storage.set("last-workspace-id", ctx.workspaceId ?? null);
      },
    },
  `,
) => {
  const root = mkdtempSync(join(tmpdir(), "pstdio-extension-event-test-"));
  tempRoots.push(root);

  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "extension-lab",
      version: "1.0.0",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
      type: "module",
    }),
  );
  writeFileSync(
    join(root, "extension.ts"),
    `
      export default {
        hooks: [
          ${hookSource}
        ],
      };
    `,
  );

  return root;
};

describe("fireExtensionEvent", () => {
  test("dispatches a host event to enabled extension hooks", async () => {
    const sourcePath = writeExtension();
    const workspacePath = join(sourcePath, "workspace");
    mkdirSync(workspacePath);
    const writes: unknown[] = [];

    const result = await fireExtensionEvent(
      withRuntimeCatalog({
        extensionService: {
          listEnabledSourcesForProject: async () => [
            {
              instance: { id: "instance-1" },
              installedSource: {
                id: "source-1",
                extension_id: "pstdio.extension-lab",
                source_kind: "local_path",
                source_path: sourcePath,
                status: "loaded",
              },
            },
          ],
        },
        extensionStorageService: {
          ...createTestDocumentStorage(),
          getKv: async () => null,
          setKv: async (input: unknown) => {
            writes.push(input);
          },
          deleteKv: async () => {},
          getCollectionItem: async () => null,
          listCollection: async () => [],
          setCollectionItem: async () => {},
          deleteCollectionItem: async () => {},
        },
        activityEventsService: {},
        fileService: {},

        projectService: {
          get: async () => ({ id: "project-1", name: "Project One", shorthand: "PO" }),
        },
        sessionService: {},
        workspaceService: {
          getDefault: async () => null,
          get: async () => ({
            id: "workspace-1",
            project_id: "project-1",
            execution_kind: "local",
            root_path: workspacePath,
            provider_state: "ready",
            initializing: true,
            setup_error: "previous setup failed",
            provider_capabilities_json: folderWorkspaceCapabilities,
            branch: "workspace/one",
            provider_params_json: {},
            provider_ref_json: null,
          }),
        },
      }) as never,
      "project-1",
      "workspace.provision",
      { workspaceId: "workspace-1", workspaceDir: "/tmp/forged" },
    );

    expect(result.delivered).toBe(1);
    expect(readFileSync(join(workspacePath, "provisioned.txt"), "utf8")).toBe("ready");
    expect(writes).toEqual([
      {
        extension_instance_id: "instance-1",
        key: "last-worktree",
        project_id: "project-1",
        scope_id: "project-1",
        scope_type: "project",
        value_json: workspacePath,
      },
      {
        extension_instance_id: "instance-1",
        key: "last-workspace-id",
        project_id: "project-1",
        scope_id: "project-1",
        scope_type: "project",
        value_json: "workspace-1",
      },
    ]);
  });
});

describe("extension event scope and diagnostics", () => {
  test("rejects a workspace owned by another project before hooks run", async () => {
    const sourcePath = writeExtension();
    const writes: unknown[] = [];
    const deps = withRuntimeCatalog({
      extensionService: {
        listEnabledSourcesForProject: async () => [
          {
            instance: { id: "instance-1" },
            installedSource: {
              id: "source-1",
              extension_id: "pstdio.extension-lab",
              source_kind: "local_path",
              source_path: sourcePath,
              status: "loaded",
            },
          },
        ],
      },
      extensionStorageService: {
        ...createTestDocumentStorage(),
        getKv: async () => null,
        setKv: async (input: unknown) => writes.push(input),
        deleteKv: async () => {},
        getCollectionItem: async () => null,
        listCollection: async () => [],
        setCollectionItem: async () => {},
        deleteCollectionItem: async () => {},
      },
      activityEventsService: {},
      fileService: {},

      projectService: { get: async () => ({ id: "project-1", name: "Project One", shorthand: "PO" }) },
      sessionService: {},
      workspaceService: {
        getDefault: async () => null,
        get: async () => ({ id: "workspace-2", project_id: "project-2" }),
      },
    }) as never;

    await expectRejection(
      fireExtensionEvent(deps, "project-1", "workspace.provision", {
        workspaceId: "workspace-2",
        workspaceDir: "/tmp/forged",
      }),
    ).toThrow("Workspace not found for project.");
    expect(writes).toEqual([]);
  });

  test("does not mount the main repo as workspace files after a worktree is removed", async () => {
    const sourcePath = writeExtension(`
      {
        id: "inspect-removed-worktree",
        ref: { kind: "hook", id: "inspect-removed-worktree" },
        event: { extensionId: "pstdio", kind: "event", id: "worktree.removed" },
        async run(ctx, event) {
          await ctx.storage.set("removed-context", {
            projectFiles: Boolean(ctx.projectFiles),
            workspaceFiles: Boolean(ctx.workspaceFiles),
            workspaceDir: event.workspaceDir ?? null,
          });
        },
      },
    `);
    const writes: Array<{ value_json?: unknown }> = [];

    await fireExtensionEvent(
      withRuntimeCatalog({
        extensionService: {
          listEnabledSourcesForProject: async () => [
            {
              instance: { id: "instance-1" },
              installedSource: {
                id: "source-1",
                extension_id: "pstdio.extension-lab",
                source_kind: "local_path",
                source_path: sourcePath,
                status: "loaded",
              },
            },
          ],
        },
        extensionStorageService: {
          ...createTestDocumentStorage(),
          getKv: async () => null,
          setKv: async (value: { value_json?: unknown }) => writes.push(value),
          deleteKv: async () => {},
          getCollectionItem: async () => null,
          listCollection: async () => [],
          setCollectionItem: async () => {},
          deleteCollectionItem: async () => {},
        },
        activityEventsService: {},
        fileService: {},

        projectService: { get: async () => ({ id: "project-1", name: "Project One", shorthand: "PO" }) },
        sessionService: {},
        workspaceService: {
          getDefault: async () => ({
            id: "home",
            project_id: "project-1",
            root_path: "/repo",
            execution_kind: "local",
            provider_id: "pstdio.root",
            provider_state: "ready",
          }),
          get: async () => ({
            id: "workspace-1",
            project_id: "project-1",
            execution_kind: "local",
            provider_id: "pstdio.worktree",
            provider_params_json: { base: "HEAD" },
            provider_ref_json: null,
            root_path: null,
          }),
        },
      }) as never,
      "project-1",
      "worktree.removed",
      { workspaceId: "workspace-1" },
    );

    expect(writes.map((value) => value.value_json)).toEqual([
      { projectFiles: true, workspaceDir: null, workspaceFiles: false },
    ]);
  });

  test("logs extension hook failures", async () => {
    const sourcePath = writeExtension(`
      {
        id: "exploding-hook",
        ref: { kind: "hook", id: "exploding-hook" },
        event: { extensionId: "pstdio", kind: "event", id: "workspace.provision" },
        run() {
          throw new Error("boom");
        },
      },
    `);
    const errorSpy = spyOn(apiLogger, "error").mockImplementation(() => {});

    try {
      const result = await fireExtensionEvent(
        withRuntimeCatalog({
          extensionService: {
            listEnabledSourcesForProject: async () => [
              {
                instance: { id: "instance-1" },
                installedSource: {
                  id: "source-1",
                  extension_id: "pstdio.extension-lab",
                  source_kind: "local_path",
                  source_path: sourcePath,
                  status: "loaded",
                },
              },
            ],
          },
          extensionStorageService: {
            ...createTestDocumentStorage(),
            getKv: async () => null,
            setKv: async () => {},
            deleteKv: async () => {},
            getCollectionItem: async () => null,
            listCollection: async () => [],
            setCollectionItem: async () => {},
            deleteCollectionItem: async () => {},
          },
          activityEventsService: {},
          fileService: {},

          projectService: {
            get: async () => ({ id: "project-1", name: "Project One", shorthand: "PO" }),
          },
          sessionService: {},
          workspaceService: { getDefault: async () => null },
        }) as never,
        "project-1",
        "workspace.provision",
        { workspaceDir: "/tmp/worktree" },
      );

      expect(result.diagnostics?.[0]?.code).toBe("hook_failed");
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy.mock.calls[0]?.[0]).toMatchObject({
        event: "extension.log",
        extensionId: "pstdio.extension-lab",
        metadata: { eventId: "workspace.provision" },
        err: { message: "boom" },
      });
      expect(errorSpy.mock.calls[0]?.[1]).toContain('Hook "pstdio.extension-lab.hook.exploding-hook" failed');
    } finally {
      errorSpy.mockRestore();
    }
  });
});
