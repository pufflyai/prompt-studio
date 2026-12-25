import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { e2eExtensions } from "../default-extensions";
import { cleanupDirs, createProjectViaApi, createTempDir, runPstdioAsync } from "./helpers";
import { waitFor } from "./hooks-infra";
import { type ApiInstance, startApi } from "./start-api";
import { SETUP_TIMEOUT, TEST_TIMEOUT } from "./timeouts";

let api: ApiInstance;
const dirs: string[] = [];
beforeAll(async () => {
  api = await startApi({ env: { PSTDIO_DEFAULT_EXTENSIONS: e2eExtensions("workbench-fixture") } });
}, SETUP_TIMEOUT);
afterAll(async () => {
  await api?.stop();
});
afterEach(() => cleanupDirs(dirs));

const command = async <T>(projectId: string, id: string, params: object) => {
  const res = await fetch(
    `${api.url}/v1/projects/${projectId}/extensions/commands/pstdio.planner.command.${id}/execute`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source: "api", params }),
    },
  );
  expect(res.status).toBe(200);
  const body = (await res.json()) as { outcome: { ok: boolean; value: T; error?: unknown } };
  if (!body.outcome.ok) throw new Error(JSON.stringify(body.outcome.error));
  return body.outcome.value;
};

test(
  "installed Planner starts work in the project folder when the project has no Git",
  async () => {
    const folder = createTempDir();
    dirs.push(folder);
    const project = await createProjectViaApi(api.url, "Folder work", folder);
    await runPstdioAsync(
      ["extensions", "add", resolve(import.meta.dirname, "../../../../extensions/pstdio-planner"), "--force"],
      folder,
      { PSTDIO_API_URL: api.url },
    );
    const workspaces = async () =>
      (await (await fetch(`${api.url}/v1/projects/${project.id}/workspaces`)).json()).items as { id: string }[];
    const [home] = await workspaces();
    type Started = { workspace: { id: string }; session: { id: string }; warnings: { reason: string }[] };
    const agent = { harnessId: "pstdio.workbench-fixture.harness.fake" };
    const prerequisite = await command<{ id: string }>(project.id, "create-ticket", { content: "# Prepare" });
    const ticket = await command<{ id: string }>(project.id, "create-ticket", {
      content: "# Write in this folder",
      dependsOn: [prerequisite.id],
    });
    const start = await command<Started>(project.id, "start-work", { ticket: ticket.id, agent });
    expect(start.workspace.id).toBe(home!.id);
    expect(start.warnings).toEqual([expect.objectContaining({ reason: "not-completed" })]);
    const session = async (id: string) =>
      (await (await fetch(`${api.url}/v1/sessions/${id}`)).json()) as { status: string; cwd: string };
    expect(realpathSync((await session(start.session.id)).cwd)).toBe(realpathSync(folder));
    expect(await waitFor(async () => (await session(start.session.id)).status === "completed")).toBe(true);
    expect(await workspaces()).toHaveLength(1);
    expect(existsSync(join(folder, ".git"))).toBe(false);
  },
  TEST_TIMEOUT,
);
