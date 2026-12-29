import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { createRegistryClient, packageSha256 } from "pst-extensions/distribution";
import { createTestApp } from "../../../test-utils/create-test-app";
import { folderProjectInput } from "../../../test-utils/folder-project-input";

let handle: Awaited<ReturnType<typeof createTestApp>> | undefined;
let registry: ReturnType<typeof Bun.serve> | undefined;
const tempRoots: string[] = [];

afterEach(async () => {
  await handle?.close();
  await registry?.stop(true);
  for (const root of tempRoots.splice(0)) rmSync(root, { force: true, recursive: true });
});

const start = async (release: { source: "git" | "registry"; ref: string }, name = "pstdio-notes") => {
  const root = mkdtempSync(join(tmpdir(), "pstdio-marketplace-contributions-"));
  tempRoots.push(root);
  const install = mock(async () => {
    throw new Error("Browsing must not prepare an extension source");
  });
  const app = await createTestApp({
    databasePath: ":memory:",
    installExtensionSource: install as never,
    release,
    storageRoot: join(root, "storage"),
  });
  handle = app;
  const response = await app.app.request("/v1/projects", {
    body: JSON.stringify(folderProjectInput({ name: "Available Contributions Project" })),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
  const project = await response.json();
  return {
    app,
    root,
    read: () => app.app.request(`/v1/projects/${project.id}/extensions/marketplace/${name}/contributions`),
    install,
  };
};

test("reads only public JSON for the compatible release and never stages an uninstalled extension", async () => {
  const id = "alice.reports";
  const version = "1.0.0";
  const sha256 = "a".repeat(64);
  const contributions = {
    groups: [{ key: "commands", rows: [{ id: `${id}.command.heartbeat`, title: "Heartbeat" }] }],
    shortcuts: [],
  };
  const manifest = JSON.stringify({ schemaVersion: 1, extensionId: id, version, sourceSha256: sha256, contributions });
  const previewHash = packageSha256(new TextEncoder().encode(manifest));
  const requests: string[] = [];
  let servedManifest = manifest;
  let previewDescriptor: unknown = { schemaVersion: 1, sha256: previewHash };
  registry = Bun.serve({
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
              enginesPstdio: `^${EXTENSION_API_VERSION}`,
              sha256,
              withdrawn: false,
              preview: previewDescriptor,
              publishedAt: "2026-12-03T10:00:00.000Z",
            },
            { id, version: "2.0.0", enginesPstdio: "^99.0.0", sha256, withdrawn: false },
          ],
        });
      if (path === `/api/alice/reports/${version}/preview/${previewHash}`) return new Response(servedManifest);
      return new Response("Unexpected package request", { status: 500 });
    },
  });
  const { read, install } = await start({ source: "registry", ref: `psx:${registry.url.origin}` }, id);

  const response = await read();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.preview).toEqual(contributions);
  expect(body.publishedAt).toBe("2026-12-03T10:00:00.000Z");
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
  expect(await createRegistryClient(registry.url.origin).latest(id, EXTENSION_API_VERSION)).toMatchObject({
    id,
    version,
  });
});

test("shows preview unavailable for a legacy source without preparing its code", async () => {
  const { app, root, read, install } = await start({ source: "git", ref: "pstdio@0.27.0" });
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
});
