import { expect, test } from "bun:test";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts";
import { createCommandRunner, normalizeExtensionSources } from "pstdio-extensions";
import { createTestCommandEnvironment } from "../../../test-utils/create-test-command-environment";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { createResourcesApi } from "./resources";
import { createSessionsApi } from "./sessions";
import { createWorkspacesApi } from "./workspaces";

test("cancelled command readers do not dispatch host work", async () => {
  const controller = new AbortController();
  let reads = 0;
  const deps = {
    sessionService: {
      query: async () => {
        reads++;
        return { rows: [], nextCursor: null };
      },
    },
    workspaceService: {
      list: async () => {
        reads++;
        return [];
      },
      get: async (id: string) => {
        reads++;
        return { id, project_id: "p" };
      },
    },
  } as never;
  const sessions = createSessionsApi(deps, { projectId: "p", project: {} as never, signal: controller.signal });
  const workspaces = createWorkspacesApi(deps, { projectId: "p", signal: controller.signal }, {} as never);
  controller.abort();
  const results = await Promise.allSettled([sessions.query(), sessions.query({ workspaceId: "w" }), workspaces.list()]);
  expect(reads).toBe(0);
  expect(results.map((result) => result.status)).toEqual(["rejected", "rejected", "rejected"]);
});

test("cancellation during workspace resolution prevents the next session lookup", async () => {
  const controller = new AbortController();
  const workspace = Promise.withResolvers<{ id: string; project_id: string }>();
  let childReads = 0;
  const sessions = createSessionsApi(
    {
      workspaceService: { get: () => workspace.promise },
      sessionService: {
        query: async () => {
          childReads++;
          return { rows: [], nextCursor: null };
        },
      },
    } as never,
    { projectId: "p", project: {} as never, signal: controller.signal },
  );
  const reading = sessions.query({ workspaceId: "w" });
  controller.abort();
  workspace.resolve({ id: "w", project_id: "p" });
  await expectRejection(reading).toThrow();
  expect(childReads).toBe(0);
});

test("a cancelled real command invocation cannot continue into later host readers", async () => {
  const started = Promise.withResolvers<void>();
  const firstRead = Promise.withResolvers<[]>();
  const controller = new AbortController();
  let laterReads = 0;
  const deps = {
    workspaceService: {
      list: async () => {
        started.resolve();
        return firstRead.promise;
      },
    },
    sessionService: {
      query: async () => {
        laterReads++;
        return { rows: [], nextCursor: null };
      },
    },
    extensionStorageService: {
      getKv: async () => {
        laterReads++;
        return null;
      },
    },
  } as never;
  const runtime = normalizeExtensionSources([
    {
      packagePath: "/tmp/read-boundary",
      sourcePath: "/tmp/read-boundary/extension.ts",
      sourceKind: "local_path",
      manifest: {
        id: "test.read-boundary",
        publisher: "test",
        name: "read-boundary",
        version: "1.0.0",
        main: "./extension.ts",
        enginesPstdio: `^${EXTENSION_API_VERSION}`,
      },
      definition: {
        commands: [
          {
            id: "read",
            ref: { kind: "command", id: "read" },
            title: "Read",
            async run(ctx: import("pstdio-api-contracts/extension-host").LegacyCommandContext) {
              await ctx.workspaces.list();
              await ctx.sessions.query();
              await ctx.storage.get("key");
              return {};
            },
          },
        ],
      },
    },
  ]);
  const runner = createCommandRunner(runtime, {
    buildEnvironment: () =>
      createTestCommandEnvironment(
        deps,
        [
          {
            instance: { id: "instance" },
            installedSource: { id: "source", extension_id: "test.read-boundary", source_path: "/tmp/read-boundary" },
          },
        ] as never,
        {
          extensionId: "test.read-boundary",
          name: "read-boundary",
          projectId: "p",
          project: { id: "p", name: "Project", shorthand: "P" },
        },
      ),
  });
  const running = runner.execute({
    commandId: "test.read-boundary.command.read",
    projectId: "p",
    signal: controller.signal,
  });
  await started.promise;
  controller.abort();
  firstRead.resolve([]);
  expect((await running).ok).toBe(false);
  expect(laterReads).toBe(0);
});

for (const target of ["default workspace", "original session"] as const) {
  test(`session creation cancels a pending ${target} read before proceeding`, async () => {
    const controller = new AbortController();
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const wait = async () => {
      entered.resolve();
      await release.promise;
    };
    let projectReads = 0;
    const sessions = createSessionsApi(
      {
        workspaceService: {
          getDefault: async () => {
            if (target === "default workspace") await wait();
            return { id: "w", project_id: "p" };
          },
        },
        sessionService: {
          get: async () => {
            await wait();
            return { id: "s", project_id: "p" };
          },
        },
        projectService: {
          get: async () => {
            projectReads++;
            return null;
          },
        },
      } as never,
      { projectId: "p", project: {} as never, signal: controller.signal },
    );
    const result = sessions
      .create(target === "original session" ? { title: "New", originalSessionId: "s" } : { title: "New" })
      .then(
        () => "created",
        (error: Error) => error.name,
      );
    await entered.promise;
    controller.abort();
    release.resolve();
    try {
      expect(await result).toBe("AbortError");
      expect(projectReads).toBe(0);
    } finally {
      release.resolve();
      await result;
    }
  });
}

test("cancelling a batch of resource identities during ownership resolution skips its database read", async () => {
  const controller = new AbortController();
  const catalog = Promise.withResolvers<{ runtime: { resourceKinds: { extensionId: string; localId: string }[] } }>();
  let reads = 0;
  const api = createResourcesApi(
    {
      extensionRuntimeCatalog: { get: () => catalog.promise },
      extensionResourceSequencesService: {
        identityMany: async () => {
          reads++;
          return [];
        },
      },
    } as never,
    { projectId: "p", extensionId: "notes", signal: controller.signal },
  );
  const pending = api.identityMany({ kind: "note", ids: ["one"] });
  controller.abort();
  catalog.resolve({ runtime: { resourceKinds: [{ extensionId: "notes", localId: "note" }] } });
  await expectRejection(pending).toThrow();
  expect(reads).toBe(0);
});
