import { afterEach, describe, expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION, viewDataEvents } from "pst-api-contracts/extension-kernel";
import { createProjectsDBService } from "pst-db";
import { closeBackendWorkers } from "pst-extensions";
import { artifactFilesFixture } from "../../../services/shared-files/artifact-files.fixture";
import { createTestExtensionProcessOwners } from "../../../test-utils/create-test-extension-process-owners";
import { EventBus } from "../../sync/event-bus";
import { createProjectExtensionRuntimeCatalog } from "../project-extension-runtime-catalog";
import { createArtifactMountWatchService } from "./watch-service";
import { createArtifactMountWriteLedger } from "./write-ledger";

type HookCall = { mount: string; paths: string[]; projectId: string; workspaceId?: string };

const services: Array<{ dispose: () => Promise<void> }> = [];
const cleanups: Array<() => void | Promise<void>> = [];

afterEach(async () => {
  // Windows cannot remove a folder while a watch handle on it is open.
  for (const service of services.splice(0)) await service.dispose();
  await closeBackendWorkers();
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const tempDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const waitFor = async (check: () => boolean, timeoutMs = 3_000) => {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for an artifact change");
    await Bun.sleep(10);
  }
};

// The hook writes into the mount it watches. Without echo suppression, it would run forever. It runs
// in a worker process, so it reports each call to a file and waits while the gate file exists.
const writeDashboardsExtension = (stateDir: string) => {
  const sourcePath = tempDir("pstdio-artifact-watch-ext-");
  const callsPath = join(stateDir, "calls.jsonl");
  const gatePath = join(stateDir, "gate");
  writeFileSync(
    join(sourcePath, "package.json"),
    JSON.stringify({
      name: "dashboards",
      version: "1.0.0",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      type: "module",
    }),
  );
  writeFileSync(
    join(sourcePath, "extension.ts"),
    `
      import { appendFileSync, existsSync } from "node:fs";
      export default {
        artifactMounts: [
          { id: "boards", ref: { kind: "artifact-mount", id: "boards" }, path: "boards", label: "Boards", watch: true },
          { id: "runs", ref: { kind: "artifact-mount", id: "runs" }, path: "runs", label: "Runs" },
        ],
        hooks: [
          {
            id: "index-boards",
            ref: { kind: "hook", id: "index-boards" },
            event: { kind: "event", id: "artifact.changed:boards" },
            async run(ctx, payload) {
              appendFileSync(${JSON.stringify(callsPath)}, JSON.stringify(payload) + "\\n");
              while (existsSync(${JSON.stringify(gatePath)})) await Bun.sleep(5);
              await ctx.artifacts.mount("boards").writeText("index.json", JSON.stringify(payload.paths));
            },
          },
        ],
      };
    `,
  );
  return {
    sourcePath,
    calls: (): HookCall[] =>
      existsSync(callsPath)
        ? readFileSync(callsPath, "utf8")
            .split("\n")
            .filter(Boolean)
            .map((line) => JSON.parse(line))
        : [],
    closeGate: () => writeFileSync(gatePath, ""),
    openGate: () => rmSync(gatePath, { force: true }),
  };
};

const createHarness = async (listProjectIds = async () => ["project-1"]) => {
  const shared = await artifactFilesFixture();
  cleanups.push(() => shared.close());
  await createProjectsDBService(shared.db).create({ id: "project-1", name: "Watched files" });
  const state = writeDashboardsExtension(tempDir("pstdio-artifact-watch-state-"));
  const { sourcePath } = state;
  const workspace = {
    id: "workspace-1",
    project_id: "project-1",
    execution_kind: "local",
    provider_state: "ready",
    root_path: tempDir("pstdio-artifact-watch-repo-") as string | null,
  };
  let enabled = true;
  const extensionService = {
    listEnabledSourcesForProject: async () =>
      enabled
        ? [
            {
              instance: { id: "instance-1" },
              installedSource: {
                id: "source-1",
                extension_id: "pstdio.dashboards",
                source_kind: "local_path",
                source_path: sourcePath,
                status: "loaded",
              },
            },
          ]
        : [],
  };
  const workspaceService = {
    get: async () => workspace,
    getDefault: async (projectId: string) => ({ ...workspace, project_id: projectId }),
  };
  const projectService = { get: async () => ({ id: "project-1", name: "Project", shorthand: "PS" }) };
  const eventBus = new EventBus();
  const catalog = createProjectExtensionRuntimeCatalog({
    extensionService: extensionService as never,
    projectService: projectService as never,
    workspaceService: workspaceService as never,
  });
  const extensionProcessOwners = createTestExtensionProcessOwners(extensionService.listEnabledSourcesForProject);
  cleanups.unshift(extensionProcessOwners.dispose);
  const service = createArtifactMountWatchService({
    deps: {
      ...shared.deps,
      artifactMountWrites: createArtifactMountWriteLedger(),
      eventBus,
      extensionProcessOwners,
      extensionRuntimeCatalog: catalog,
      extensionService,
      projectService,
      workspaceService,
    } as never,
    listProjectIds,
  });
  services.push(service);

  const boards = (root = workspace.root_path) =>
    join(root ?? "", ".pstdio", "extension-storage", "pstdio.dashboards", "boards");
  const changeEvents = () =>
    eventBus
      .getSince(0)
      .filter((event) => event.table === "extension_events")
      .map((event) => (event.data as { eventId: string }).eventId);
  return {
    boards,
    eventBus,
    catalog,
    changeEvents,
    disable: () => {
      enabled = false;
      catalog.invalidate({ projectId: "project-1", reason: "enablement_changed" });
    },
    service,
    state,
    workspace,
  };
};

test.skipIf(process.platform !== "darwin").each(["registration fails", "root disappears", "root briefly changes"])(
  "retries an incomplete flat watch on the next refresh when its %s",
  async (mode) => {
    const nativeWatch = fs.watch;
    let flatStarts = 0;
    let treeStarts = 0;
    const failFirstFlatWatch = (...args: [fs.PathLike, unknown?, unknown?]) => {
      const [path, options] = args;
      const isTarget =
        typeof path === "string" &&
        path.endsWith(join("pstdio.dashboards", "boards")) &&
        options &&
        typeof options === "object" &&
        "recursive" in options;
      const flat = isTarget && options.recursive === false;
      if (flat && ++flatStarts === 1 && mode === "registration fails") {
        throw Object.assign(new Error("Cannot open native flat watch"), { code: "ENOSPC" });
      }
      const handle = Reflect.apply(nativeWatch, fs, args);
      if (isTarget && options.recursive === true && ++treeStarts === 1 && mode !== "registration fails") {
        fs.renameSync(path, `${path}.parked`);
        if (mode === "root briefly changes") mkdirSync(path);
      }
      if (flat && flatStarts === 1 && mode === "root briefly changes") {
        fs.renameSync(path, `${path}.replacement`);
        fs.renameSync(`${path}.parked`, path);
      }
      return handle;
    };
    const registration = spyOn(fs, "watch").mockImplementation(failFirstFlatWatch as typeof nativeWatch);
    try {
      const harness = await createHarness();
      await harness.service.refresh();
      const expectedFlatStarts = mode === "root disappears" ? 1 : 2;
      expect({ treeStarts, flatStarts }).toEqual({ treeStarts: 2, flatStarts: expectedFlatStarts });
      await harness.service.refresh();
      expect({ treeStarts, flatStarts }).toEqual({ treeStarts: 2, flatStarts: expectedFlatStarts });
    } finally {
      registration.mockRestore();
    }
  },
);

describe("artifact mount watch service", () => {
  test("runs hooks and notifies views once per burst of direct edits to a watched mount", async () => {
    const harness = await createHarness();
    await harness.service.refresh();
    // macOS FSEvents drops changes made right after a stream starts.
    await Bun.sleep(100);

    writeFileSync(join(harness.boards(), "sales.json"), "{}");
    writeFileSync(join(harness.boards(), "ops.json"), "{}");
    mkdirSync(join(harness.boards(), "..", "runs"), { recursive: true });
    writeFileSync(join(harness.boards(), "..", "runs", "run-1.json"), "{}");

    // The hook logs its call before writing. Watch for echoes only after the index exists.
    const indexPath = join(harness.boards(), "index.json");
    await waitFor(() => existsSync(indexPath));
    await Bun.sleep(1_500);
    expect(harness.state.calls()).toEqual([
      expect.objectContaining({
        projectId: "project-1",
        workspaceId: "workspace-1",
        mount: "boards",
        paths: ["ops.json", "sales.json"],
      }),
    ]);
    expect(harness.changeEvents()).toEqual(["artifact.changed:pstdio.dashboards.artifact.boards"]);
    expect(readFileSync(indexPath, "utf8")).toBe('["ops.json","sales.json"]');
  });

  test("a catalog retry picks up new mount targets without another source edit", async () => {
    const harness = await createHarness();
    await harness.service.refresh();
    harness.workspace.root_path = tempDir("pstdio-artifact-watch-retry-");
    harness.eventBus.emit("extension_events", "set", {
      id: crypto.randomUUID(),
      projectId: "project-1",
      eventId: viewDataEvents.extensionCatalogChanged.id,
    });
    await waitFor(() => existsSync(harness.boards()));
  });

  test("moves watches with the default workspace and closes them when the extension is disabled", async () => {
    const harness = await createHarness();
    await harness.service.refresh();
    const firstBoards = harness.boards();

    harness.workspace.root_path = tempDir("pstdio-artifact-watch-moved-");
    await harness.service.refresh();
    await Bun.sleep(100);
    writeFileSync(join(firstBoards, "old.json"), "{}");
    writeFileSync(join(harness.boards(), "new.json"), "{}");
    await waitFor(() => harness.state.calls().length > 0);
    await Bun.sleep(400);
    expect(harness.state.calls().map((call) => call.paths)).toEqual([["new.json"]]);

    harness.disable();
    await harness.service.refresh();
    writeFileSync(join(harness.boards(), "after-disable.json"), "{}");
    await Bun.sleep(1_200);
    expect(harness.state.calls()).toHaveLength(1);
  });

  test("does not watch when the default workspace has no local root", async () => {
    const harness = await createHarness();
    const localRoot = harness.workspace.root_path;
    harness.workspace.root_path = null;
    await harness.service.refresh();

    mkdirSync(harness.boards(localRoot), { recursive: true });
    writeFileSync(join(harness.boards(localRoot), "x.json"), "{}");
    await Bun.sleep(400);
    expect(harness.changeEvents()).toEqual([]);
  });

  test("does not create the folder of a default workspace that is gone", async () => {
    const harness = await createHarness();
    const missingRoot = join(harness.workspace.root_path ?? "", "moved-away");
    harness.workspace.root_path = missingRoot;

    await harness.service.refresh();

    expect(existsSync(missingRoot)).toBe(false);
  });

  test("dispose waits for a running reconcile and starts no watch after it", async () => {
    const projects = Promise.withResolvers<string[]>();
    const harness = await createHarness(() => projects.promise);
    let disposed = false;

    const disposing = harness.service.dispose().then(() => {
      disposed = true;
    });
    await Bun.sleep(20);
    expect(disposed).toBe(false);

    projects.resolve(["project-1"]);
    await disposing;
    expect(existsSync(harness.boards())).toBe(false);
  });

  test("dispose loads no further projects once the current one settles", async () => {
    const projects = Promise.withResolvers<string[]>();
    const harness = await createHarness(() => projects.promise);
    const firstLoad = Promise.withResolvers<void>();
    const loadProject = harness.catalog.get;
    const loaded: string[] = [];
    const get = spyOn(harness.catalog, "get").mockImplementation(async (projectId) => {
      loaded.push(projectId);
      await firstLoad.promise;
      return loadProject(projectId);
    });
    try {
      projects.resolve(["project-1", "project-2"]);
      await waitFor(() => loaded.length > 0);
      const disposing = harness.service.dispose();
      firstLoad.resolve();
      await disposing;
      expect(loaded).toEqual(["project-1"]);
    } finally {
      get.mockRestore();
    }
  });

  test("dispose waits for hooks that are still handling a change", async () => {
    const harness = await createHarness();
    harness.state.closeGate();
    await harness.service.refresh();
    await Bun.sleep(100);
    writeFileSync(join(harness.boards(), "sales.json"), "{}");
    await waitFor(() => harness.state.calls().length > 0);

    let disposed = false;
    const disposing = harness.service.dispose().then(() => {
      disposed = true;
    });
    await Bun.sleep(20);
    expect(disposed).toBe(false);

    harness.state.openGate();
    await disposing;
  });
});
