import { expect, test } from "bun:test";
import { createMemoryRepoFiles, makeCommandContext } from "@pstdio/sdk/testing";
import { deployedTemplatesView } from "./deployed-workbench";
import { jobFile, removeJobTemplate, saveJobTemplate } from "./testing/job-templates";
import { createRunStorage } from "./testing/run-storage-fixture";

function fixture() {
  const files = createMemoryRepoFiles();
  const items = [
    { name: "dev", version: "2.0.0", status: "available" },
    { name: "dev", version: "1.1.0", status: "active" },
    { name: "dev", version: "1.0.0", status: "retired" },
    { name: "other", version: "1.10.0", status: "available" },
    { name: "other", version: "1.9.0", status: "available" },
    { name: "other", version: "1.10.0-rc.1", status: "available" },
  ];
  const ctx = makeCommandContext({
    storage: createRunStorage(),
    params: {},
    overrides: {
      workspaceFiles: undefined,
      projectFiles: files,
      connections: { request: async <T>() => ({ status: 200, headers: {}, body: { items, next_cursor: null } as T }) },
    },
  });
  Reflect.deleteProperty(ctx.account, "workspaceSession");
  return { ctx, files, query: async () => (await deployedTemplatesView.body.query(ctx)).rows.map((row) => row.values) };
}

test("Templates prefers the active deployment and otherwise the newest available version", async () => {
  const { query } = fixture();
  expect(await query()).toMatchObject([
    { name: "dev", version: "1.1.0" },
    { name: "other", version: "1.10.0" },
  ]);
});

test("Templates includes current project jobs without exposing commands or retaining deleted jobs", async () => {
  const { ctx, query } = fixture();
  const job = { kind: "tests", name: "check", cpu: "1", memory: "1Gi", disk: 2, command: "make check" };
  await saveJobTemplate.run(ctx, job);
  await saveJobTemplate.run(ctx, { ...job, kind: "preview", name: "docs", port: 8080 });
  const rows = await query();
  expect(rows.map((row) => row.name)).toEqual(["dev", "other", "check", "docs"]);
  expect(JSON.stringify(rows)).not.toContain("make check");
  await removeJobTemplate.run(ctx, { kind: "tests" });
  expect((await query()).map((row) => row.name)).toEqual(["dev", "other", "docs"]);
});

test("invalid project JSON leaves the deployed catalog visible", async () => {
  const { files, query } = fixture();
  await files.writeText(jobFile, "{");
  expect((await query()).map((row) => row.name)).toContain("dev");
});
