import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestApp } from "../../../test-utils/create-test-app";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";

let handle: Awaited<ReturnType<typeof createTestApp>>;
let tempRoot: string;
const effort = {
  type: "select" as const,
  defaultValue: "medium",
  options: [
    { label: "Medium", value: "medium" },
    { label: "High", value: "high" },
  ],
};

beforeAll(async () => {
  tempRoot = mkdtempSync(join(tmpdir(), "harness-param-defaults-"));
  handle = await createTestApp({
    databasePath: ":memory:",
    storageRoot: join(tempRoot, "storage"),
    harnessRegistry: createTestHarnessRegistry([
      createTestHarnessRecord("effort", {
        provider: {
          params: { effort, fast: { type: "boolean" } },
          listModels: () => [
            {
              id: "high-default",
              paramOverrides: { effort: { ...effort, defaultValue: "high" }, fast: { type: "boolean" as const } },
            },
            { id: "no-effort", paramOverrides: { effort: null, fast: null } },
          ],
        },
      }),
    ]),
  });
});

afterAll(async () => {
  await handle.close();
  rmSync(tempRoot, { recursive: true, force: true });
});

test("reads model defaults while keeping explicitly configured project parameters", async () => {
  const response = await handle.app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(folderProjectInput({ name: "Model defaults" })),
  });
  const project = await response.json();
  const path = `/v1/projects/${project.id}/harnesses/${encodeURIComponent(testHarnessId("effort"))}/params`;
  const initial = await handle.app.request(`${path}?model=high-default`);
  expect(initial.status).toBe(200);
  expect((await initial.json()).defaults).toEqual({ effort: "high" });

  const configured = await handle.app.request(path, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ params: { effort: "medium" } }),
  });
  expect(configured.status).toBe(200);
  const restored = await handle.app.request(`${path}?model=high-default`);
  expect((await restored.json()).defaults).toEqual({ effort: "medium" });
  const disabled = await handle.app.request(`${path}?model=no-effort`);
  expect(await disabled.json()).toEqual({ schema: {}, defaults: {} });
});

test("applying a Runtime preset commits model and option overrides together and keeps unrelated settings", async () => {
  const headers = { "content-type": "application/json" };
  const created = await handle.app.request("/v1/projects", {
    method: "POST",
    headers,
    body: JSON.stringify(folderProjectInput({ name: "Presets" })),
  });
  const project = await created.json();
  const path = `/v1/projects/${project.id}`;
  const agent = testHarnessId("effort");
  const paramsPath = `${path}/harnesses/${encodeURIComponent(agent)}/params`;
  const patch = (model: string | undefined, params: Record<string, string | boolean>) =>
    handle.app.request(path, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ default_agent_id: agent, default_agent_model: model, default_agent_params: params }),
    });
  expect((await patch("no-effort", {})).status).toBe(200);
  expect((await patch(undefined, { effort: "high" })).status).toBe(400);
  expect((await patch("high-default", { effort: "medium", fast: true })).status).toBe(200);
  expect((await patch("high-default", { effort: "high" })).status).toBe(200);
  expect((await patch("no-effort", { effort: "high" })).status).toBe(400);
  expect(await (await handle.app.request(path)).json()).toMatchObject({ default_agent_model: "high-default" });
  expect(await (await handle.app.request(paramsPath)).json()).toMatchObject({
    defaults: { effort: "high", fast: true },
  });
});
