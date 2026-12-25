import { expect, spyOn } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { testProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { provisionProjectWorkspaces } from "../workspaces/provision-coordinator";
import { initializeProjectWorkspace } from "./project-folder";

const loggingTest = (name: string, run: (handle: EndpointApp, root: string) => Promise<void>) =>
  testProjectHome(name, async ({ open, root }) => {
    const previous = { ...process.env };
    try {
      process.env.PSTDIO_LOG_PATH = join(root, "logs.jsonl");
      process.env.PSTDIO_LOG_LEVEL = "warn";
      const handle = await open();
      try {
        await handle.startupSettled;
        await run(handle, root);
      } finally {
        await handle.close();
      }
    } finally {
      for (const key of ["PSTDIO_LOG_PATH", "PSTDIO_LOG_LEVEL"]) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    }
  });

const setupEntries = (root: string, projectId: string) =>
  readFileSync(join(root, "logs.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((entry) => entry.event === "runtime.setup.phase" && entry.project_id === projectId);

loggingTest("project logs retain the failed setup step when the workspace records its error", async (handle, root) => {
  const project = await handle.deps.projectService.create({ name: "Project" });
  const folder = join(root, "project");
  mkdirSync(folder);
  await initializeProjectWorkspace(
    handle.deps,
    project.id,
    { provider_id: "pstdio.root", params: { path: folder } },
    async () => {
      throw new Error("fixture setup failed");
    },
  );
  expect(setupEntries(root, project.id)).toContainEqual(
    expect.objectContaining({ phase: "project.extensions", state: "failed" }),
  );
  expect(await handle.deps.workspaceService.getDefault(project.id)).toMatchObject({
    initializing: false,
    setup_error: "fixture setup failed",
  });
});

loggingTest("background provisioning waits for restored folder setup", async (handle, root) => {
  const project = await handle.deps.projectService.create({ name: "Restored project" });
  const folder = join(root, "restored");
  mkdirSync(folder);
  const started = Promise.withResolvers<void>();
  const allowSetup = Promise.withResolvers<[]>();
  const setup = initializeProjectWorkspace(
    handle.deps,
    project.id,
    { provider_id: "pstdio.root", params: { path: folder } },
    () => {
      started.resolve();
      return allowSetup.promise;
    },
    { restored: true },
  );
  await started.promise;
  const provisioningStates: boolean[] = [];
  const service = handle.deps.workspaceService;
  const list = service.list.bind(service);
  const observed = spyOn(service, "list").mockImplementation(async (projectId) => {
    const workspaces = await list(projectId);
    provisioningStates.push(workspaces.some((workspace) => workspace.initializing));
    return workspaces;
  });
  const background = provisionProjectWorkspaces(handle.deps, project.id);

  try {
    expect(await service.getDefault(project.id)).toMatchObject({ initializing: true, provider_state: "ready" });
  } finally {
    allowSetup.resolve([]);
    try {
      await Promise.all([setup, background]);
    } finally {
      observed.mockRestore();
    }
  }
  expect(provisioningStates).toEqual([false]);
});
