import { expect, mock, spyOn } from "bun:test";
import { join } from "node:path";
import { createRegistryClient, packageSha256 } from "pst-extensions/distribution";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { testProjectHome } from "../../../test-utils/test-project-home";
import type { OpenTestApp } from "../../../test-utils/test-with-app";

const start = async (
  open: OpenTestApp,
  release: { source: "git" | "registry"; ref: string },
  name = "pstdio-notes",
) => {
  const install = mock(async () => {
    throw new Error("Browsing must not prepare an extension source");
  });
  const app = await open({
    installExtensionSource: install as never,
    release,
  });
  try {
    await app.startupSettled;
    const response = await app.app.request("/v1/projects", {
      body: JSON.stringify(folderProjectInput({ name: "Available Contributions Project" })),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    const project = await response.json();
    return {
      app,

      read: () => app.app.request(`/v1/projects/${project.id}/extensions/marketplace/${name}/contributions`),
      install,
    };
  } catch (err) {
    await app.close();
    throw err;
  }
};

testProjectHome(
  "reads only public JSON for the compatible release and never stages an uninstalled extension",
  async ({ open, mode }) => {
    const id = "alice.reports";
    const version = "1.0.0";
    const sha256 = "a".repeat(64);
    const contributions = {
      groups: [{ key: "commands", rows: [{ id: `${id}.command.heartbeat`, title: "Heartbeat" }] }],
      shortcuts: [],
    };
    const manifest = JSON.stringify({
      schemaVersion: 1,
      extensionId: id,
      version,
      sourceSha256: sha256,
      contributions,
    });
    const previewHash = packageSha256(new TextEncoder().encode(manifest));
    const requests: string[] = [];
    let servedManifest = manifest;
    let previewDescriptor: unknown = { schemaVersion: 1, sha256: previewHash };
    const registry = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request) => {
        const path = new URL(request.url).pathname;
        requests.push(path);
        if (path === "/api/catalog")
          return Response.json({ items: [{ id, displayName: "", description: "" }], nextCursor: null });
        if (path === "/api/alice/reports/versions")
          return Response.json({
            versions: [
              {
                id,
                version,
                enginesPstdio: `^${mode.apiVersion}`,
                sha256,
                withdrawn: false,
                preview: previewDescriptor,
              },
              { id, version: "2.0.0", enginesPstdio: "^99.0.0", sha256, withdrawn: false },
            ],
          });
        if (path === `/api/alice/reports/${version}/preview/${previewHash}`) return new Response(servedManifest);
        return new Response("Unexpected package request", { status: 500 });
      },
    });
    try {
      const { app, read, install } = await start(open, { source: "registry", ref: `psx:${registry.url.origin}` }, id);

      try {
        const response = await read();
        expect(response.status).toBe(200);
        expect((await response.json()).preview).toEqual(contributions);
        expect(requests).toEqual([
          "/api/catalog",
          "/api/alice/reports/versions",
          `/api/alice/reports/${version}/preview/${previewHash}`,
        ]);
        expect(install).not.toHaveBeenCalled();

        servedManifest = "{}";
        expect((await read()).status).toBe(409);
        expect(install).not.toHaveBeenCalled();

        previewDescriptor = { schemaVersion: 1, sha256: "invalid" };
        expect((await read()).status).toBe(409);
        expect(await createRegistryClient(registry.url.origin).latest(id, mode.apiVersion)).toMatchObject({
          id,
          version,
        });
      } finally {
        await app.close();
      }
    } finally {
      await registry.stop(true);
    }
  },
);

testProjectHome("shows preview unavailable for a legacy source without preparing its code", async ({ open, root }) => {
  const { app, read, install } = await start(open, { source: "git", ref: "pstdio@0.27.0" });
  try {
    const sourcePath = join(root, "other-note-tool");
    await Bun.write(join(sourcePath, "package.json"), JSON.stringify({ name: "notes" }));
    await app.deps.extensionService.registerInstalledSource({
      displayName: "Unrelated notes tool",
      extensionId: "other.notes",
      installName: "pstdio-notes",
      name: "notes",
      manifest: { id: "other.notes", name: "notes" },
      sourcePath,
      sourceKind: "local_path",
      version: "1.0.0",
    });
    const loadRuntime = spyOn(app.deps.extensionRuntimeCatalog, "getSourcesRuntime");
    try {
      expect((await read()).status).toBe(409);
      expect(install).not.toHaveBeenCalled();
      expect(loadRuntime).not.toHaveBeenCalled();
    } finally {
      loadRuntime.mockRestore();
    }
  } finally {
    await app.close();
  }
});
