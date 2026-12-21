import { expect } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { nativeAccountFile } from "../../../services/account/native-account";
import { createNativeStore } from "../../../services/account/native-store";
import { testProjectHome } from "../../../test-utils/test-project-home";

// Critical: a creator must have a current project grant before required tools are inspected.
testProjectHome(
  "creating a team project prepares its folder with current access to managed extensions",
  async ({ root, mode, open, databasePath, storageRoot }) => {
    const source = join(root, "team-tool");
    await mkdir(source);
    await writeFile(
      join(source, "package.json"),
      JSON.stringify({
        name: "team-tool",
        publisher: "example",
        version: "1.0.0",
        main: "./extension.ts",
        engines: { pstdio: `^${mode.apiVersion}` },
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
          return Response.json([{ accountId: "team", name: "Team", role: "owner", features: { relay: true } }]);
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
          const id = decodeURIComponent(url.pathname.slice("/v1/workbenches/".length));
          workbenches.set(id, !workbenches.has(id) || workbenches.get(id) === true || body.grantSelf === true);
          return Response.json({ ok: true });
        }
        if (url.pathname === "/v1/teams/team/managed-extensions/policy") return Response.json([]);
        if (url.pathname === "/v1/devices/presence") return Response.json({ ok: true });
        return Response.json({ error: "Not found" }, { status: 404 });
      },
    });
    let host: Awaited<ReturnType<typeof open>> | undefined;
    try {
      host = await open();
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
      const path = join(root, "team-folder");
      await mkdir(path);
      const response = await host.app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Team folder",
          teamAccountId: "team",
          initial_workspace: { provider_id: "pstdio.root", params: { path } },
        }),
      });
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
    }
  },
);
