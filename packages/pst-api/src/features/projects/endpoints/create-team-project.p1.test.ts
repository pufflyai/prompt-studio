import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { nativeAccountFile } from "../../../services/account/native-account";
import { createNativeStore } from "../../../services/account/native-store";
import { createTestApp } from "../../../test-utils/create-test-app";

// Critical: a creator must have a current project grant before required tools are inspected.
test("a team project opens an existing folder or prepares a new one with access to managed extensions", async () => {
  const root = await mkdtemp(join(tmpdir(), "create-team-project-"));
  const previous = { home: process.env.PSTDIO_HOME, defaults: process.env.PSTDIO_DEFAULT_EXTENSIONS };
  process.env.PSTDIO_HOME = join(root, "home");
  const source = join(root, "team-tool");
  await mkdir(source);
  await writeFile(
    join(source, "package.json"),
    JSON.stringify({
      name: "team-tool",
      publisher: "example",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    }),
  );
  await writeFile(join(source, "extension.ts"), "export default {};");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([{ source, installName: "team-tool", skipInstall: true }]);
  const workbenches = new Map<string, boolean>();
  const manager = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/v1/account") return Response.json({ features: { relay: true } });
      if (url.pathname === "/v1/teams")
        return Response.json(
          ["team", "other"].map((id) => ({ accountId: id, name: id, role: "owner", features: { relay: true } })),
        );
      if (url.pathname === "/v1/workbenches")
        return Response.json(
          url.searchParams.get("accountId") === "team"
            ? [...workbenches].map(([workbenchId, granted]) => ({
                workbenchId,
                ...(granted ? { grantId: `grant-${workbenchId}` } : {}),
              }))
            : [],
        );
      if (request.method === "POST" && url.pathname.startsWith("/v1/workbenches/")) {
        const body = await request.json();
        const [, id, action] = url.pathname.slice("/v1/workbenches".length).split("/").map(decodeURIComponent);
        if (action === "move") {
          workbenches.set(id, true);
          return Response.json({ state: "moved" });
        }
        workbenches.set(id, !workbenches.has(id) || workbenches.get(id) === true || body.grantSelf === true);
        return Response.json({ ok: true });
      }
      if (url.pathname === "/v1/teams/team/managed-extensions/policy") return Response.json([]);
      if (url.pathname === "/v1/devices/presence") return Response.json({ ok: true });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
  let host: Awaited<ReturnType<typeof createTestApp>> | undefined;
  try {
    const databasePath = join(root, "db");
    const storageRoot = join(root, "storage");
    host = await createTestApp({ databasePath, storageRoot });
    await host.startupSettled;
    const { environmentId } = await host.deps.environmentService.get();
    await createNativeStore(nativeAccountFile(databasePath, storageRoot)).save({
      managerOrigin: manager.url.origin,
      relayOrigin: manager.url.origin,
      accountId: "creator",
      deviceId: environmentId,
      token: "owned-fixture-credential",
    });
    await host.deps.accountService.refresh();
    const { app } = host;
    const create = async (folder: string, teamAccountId?: string) => {
      const path = join(root, folder);
      await mkdir(path, { recursive: true });
      return app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: folder,
          teamAccountId,
          initial_workspace: { provider_id: "pstdio.root", params: { path } },
        }),
      });
    };
    const local = await (await create("existing-folder")).json();
    expect(workbenches.has(local.id)).toBe(false);
    const shared = await create("existing-folder", "team");
    expect(shared.status).toBe(200);
    expect(await shared.json()).toMatchObject({ id: local.id, created: false });
    expect((await host.deps.accountService.status()).teamProjects).toEqual({ [local.id]: "team" });
    // The people in its team would lose the project without a word.
    const taken = await create("existing-folder", "other");
    expect(taken.status).toBe(400);
    expect((await taken.json()).error).toContain("already belongs to another team");
    expect((await host.deps.accountService.status()).teamProjects).toEqual({ [local.id]: "team" });

    const response = await create("team-folder", "team");
    expect(response.status).toBe(201);
    const project = await response.json();
    const workspace = await host.deps.workspaceService.getDefault(project.id);
    expect(workspace?.setup_error).toBeNull();
    expect(await host.deps.accountService.readManagedProjectPolicy(project.id)).toEqual([]);
    expect(workbenches.get(project.id)).toBe(true);
    workbenches.set(project.id, false);
    await expect(host.deps.accountService.readManagedProjectPolicy(project.id)).rejects.toThrow(
      "Current project access is required to install managed extensions",
    );
  } finally {
    await host?.close();
    await manager.stop(true);
    await rm(root, { recursive: true, force: true });
    if (previous.home === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previous.home;
    if (previous.defaults === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
    else process.env.PSTDIO_DEFAULT_EXTENSIONS = previous.defaults;
  }
});
