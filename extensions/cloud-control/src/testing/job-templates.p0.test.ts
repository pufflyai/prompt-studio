import { expect, test } from "bun:test";
import { createMemoryRepoFiles, makeCommandContext } from "@pstdio/sdk/testing";
import { listJobTemplates, removeJobTemplate, saveJobTemplate } from "./job-templates";
import { createRunStorage } from "./run-storage-fixture";

test("users can create, edit and remove project templates without a deployment or login", async () => {
  const files = createMemoryRepoFiles();
  const ctx = makeCommandContext({
    storage: createRunStorage(),
    params: {},
    overrides: { projectFiles: files, workspaceFiles: undefined },
  });
  const tests = { kind: "tests", name: "lint", command: "make check", cpu: "1", memory: "1Gi", disk: 2 };
  await saveJobTemplate.run(ctx, tests);
  await saveJobTemplate.run(ctx, { ...tests, kind: "preview", name: "docs", command: "make serve", port: 8080 });
  await saveJobTemplate.run(ctx, { ...tests, command: "make ci" });
  expect(await listJobTemplates.run(ctx, {})).toMatchObject({ tests: { command: "make ci" }, preview: { port: 8080 } });
  await expect(saveJobTemplate.run(ctx, { ...tests, kind: "preview", port: 22 })).rejects.toThrow("port");
  await removeJobTemplate.run(ctx, { kind: "tests" });
  const remaining = JSON.parse(await files.readText(".pstdio/cloud.json"));
  expect(remaining.tests).toBeUndefined();
  expect(remaining.preview.port).toBe(8080);
});
