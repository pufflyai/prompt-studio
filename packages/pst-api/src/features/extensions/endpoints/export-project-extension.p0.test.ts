import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppBindings } from "../../../types";
import type { ExtensionsRouteDeps } from "../deps";
import { exportProjectExtensionHandler, exportProjectExtensionRoute } from "./export-project-extension";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
const setup = async () => {
  const root = await mkdtemp(join(tmpdir(), "export-route-"));
  roots.push(root);
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      publisher: "test",
      name: "tool",
      version: "1.0.0",
      main: "extension.ts",
      engines: { pstdio: "^0.2.0" },
    }),
  );
  await writeFile(join(root, "extension.ts"), "export default {};");
  const extensionService = {
    getProjectExtensionInstance: async (projectId: string, instanceId: string) =>
      projectId === "project" && instanceId === "instance" ? { installedSource: { source_path: root } } : undefined,
  } as unknown as ExtensionsRouteDeps["extensionService"];
  const app = new OpenAPIHono<AppBindings>();
  app.openapi(exportProjectExtensionRoute, exportProjectExtensionHandler({ extensionService }));
  return { app, root };
};

test("returns a downloadable ZIP for a project-owned extension", async () => {
  const { app } = await setup();
  const response = await app.request("/projects/project/extensions/instance/export");
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/zip");
  expect(response.headers.get("content-disposition")).toBe('attachment; filename="test.tool-1.0.0.zip"');
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(Array.from(new Uint8Array(await response.arrayBuffer()).slice(0, 4))).toEqual([80, 75, 3, 4]);
});

test("cannot export an instance from a different project", async () => {
  const { app } = await setup();
  expect((await app.request("/projects/other/extensions/instance/export")).status).toBe(404);
});

test("returns an actionable error for a broken extension source", async () => {
  const { app, root } = await setup();
  await rm(join(root, "extension.ts"));
  const response = await app.request("/projects/project/extensions/instance/export");
  expect(response.status).toBe(400);
  expect((await response.json()).error).toContain("entry point");
});
