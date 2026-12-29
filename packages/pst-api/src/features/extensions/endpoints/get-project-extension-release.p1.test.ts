import { afterEach, expect, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { registrySourceRef } from "pst-extensions/distribution";
import { createRegistryExtensionSource } from "../../../services/registry-extension-source";
import type { AppBindings } from "../../../types";
import type { ExtensionsRouteDeps } from "../deps";
import { getProjectExtensionReleaseHandler, getProjectExtensionReleaseRoute } from "./get-project-extension-release";

const publishedAt = "2026-12-03T10:00:00.000Z";
const servers: ReturnType<typeof Bun.serve>[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop(true)));
});

const setup = (installedSource: Record<string, unknown> | ((registry: string) => Record<string, unknown>)) => {
  const requests: string[] = [];
  const registry = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) => {
      requests.push(new URL(request.url).pathname);
      return Response.json({
        versions: ["1.0.0", "1.1.0"].map((version, index) => ({
          id: "alice.notes",
          version,
          enginesPstdio: "^0.1.0",
          sha256: "a".repeat(64),
          withdrawn: false,
          publishedAt: `2026-12-0${3 + index}T10:00:00.000Z`,
        })),
      });
    },
  });
  servers.push(registry);
  const origin = registry.url.origin;
  const source = typeof installedSource === "function" ? installedSource(origin) : installedSource;
  const extensionService = {
    getProjectExtensionInstance: async (projectId: string, instanceId: string) =>
      projectId === "project" && instanceId === "instance" ? { installedSource: source } : undefined,
  } as unknown as ExtensionsRouteDeps["extensionService"];
  const extensionUpgradeService = createRegistryExtensionSource({
    release: { source: "registry", ref: `psx:${origin}` },
  }) as unknown as ExtensionsRouteDeps["extensionUpgradeService"];
  const app = new OpenAPIHono<AppBindings>();
  app.openapi(
    getProjectExtensionReleaseRoute,
    getProjectExtensionReleaseHandler({ extensionService, extensionUpgradeService }),
  );
  return { app, registry, requests };
};
const registryInstall = (registry: string) => ({
  source_kind: "registry",
  extension_id: "alice.notes",
  version: "1.0.0",
  source_ref: registrySourceRef({ registry, id: "alice.notes", version: "1.0.0" }),
});

test("dates the installed release, not the newest one", async () => {
  const { app, requests } = setup(registryInstall);
  const response = await app.request("/projects/project/extensions/instance/release");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ version: "1.0.0", publishedAt });
  expect(requests).toEqual(["/api/alice/notes/versions"]);
});

test("reports no date for a folder install without contacting the registry", async () => {
  const { app, requests } = setup({
    source_kind: "local_path",
    extension_id: "alice.notes",
    version: "1.0.0",
    source_ref: null,
  });
  const response = await app.request("/projects/project/extensions/instance/release");
  expect(await response.json()).toEqual({ version: "1.0.0", publishedAt: null });
  expect(requests).toEqual([]);
});

test("reports an unreachable registry instead of inventing a date", async () => {
  const { app, registry } = setup(registryInstall);
  await registry.stop(true);
  const response = await app.request("/projects/project/extensions/instance/release");
  expect(response.status).toBe(503);
});

test("cannot read an instance from a different project", async () => {
  const { app } = setup(registryInstall);
  expect((await app.request("/projects/other/extensions/instance/release")).status).toBe(404);
});

test("does not date a registry source without an installed version", async () => {
  const { app, requests } = setup((registry) => ({ ...registryInstall(registry), version: null }));
  const response = await app.request("/projects/project/extensions/instance/release");
  expect(await response.json()).toEqual({ version: null, publishedAt: null });
  expect(requests).toEqual([]);
});
