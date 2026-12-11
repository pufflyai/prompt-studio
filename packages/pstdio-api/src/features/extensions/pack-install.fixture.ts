import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { packExtensionSource } from "pstdio-extensions/distribution";
import { createTestApp } from "../../test-utils/create-test-app";
import { setupProjectExtensions } from "../projects/project-extension-setup";

export const withPacks = async (
  run: (fixture: {
    handle: Awaited<ReturnType<typeof createTestApp>>;
    createProject: (setup?: boolean) => Promise<string>;
    root: string;
    publish: (id: string, members?: string[], version?: string, scope?: "repo" | "user") => Promise<void>;
    unavailable: Set<string>;
  }) => Promise<void>,
) => {
  const root = await mkdtemp(join(tmpdir(), "shared-extension-packs-"));
  const previous = {
    PSTDIO_HOME: process.env.PSTDIO_HOME,
    PSTDIO_DEFAULT_EXTENSIONS: process.env.PSTDIO_DEFAULT_EXTENSIONS,
  };
  process.env.PSTDIO_HOME = join(root, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  const packages = new Map<string, Awaited<ReturnType<typeof packExtensionSource>>>();
  const versions = new Map<string, Awaited<ReturnType<typeof packExtensionSource>>[]>();
  const publish = async (id: string, members?: string[], version = "1.0.0", scope?: "repo" | "user") => {
    const [publisher, name] = id.split(".");
    const dir = join(root, id);
    await mkdir(dir, { recursive: true });
    await Bun.write(
      join(dir, "package.json"),
      JSON.stringify({
        name,
        publisher,
        version,
        main: "extension.ts",
        ...(scope ? { pstdio: { scope } } : {}),
        engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
        ...(members ? { extensionPack: members } : {}),
      }),
    );
    await Bun.write(join(dir, "extension.ts"), "export default {};");
    const packed = await packExtensionSource(dir);
    packages.set(id, packed);
    versions.set(id, [...(versions.get(id) ?? []).filter((entry) => entry.manifest.version !== version), packed]);
  };
  for (const name of ["code", "planning", "common"])
    await publish(`alice.${name}`, name !== "common" ? ["alice.common"] : undefined);
  const unavailable = new Set<string>();
  const commonRequests = Promise.withResolvers<void>();
  let requests = 0;
  const registry = Bun.serve({
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/api/catalog")
        return Response.json({
          items: [...packages].map(([id, value]) => ({
            id,
            displayName: id,
            description: "",
            extensionPack: value.manifest.extensionPack,
          })),
          nextCursor: null,
        });
      const match = /^\/api\/([^/]+)\/([^/]+)\/(versions|([^/]+)\/file)$/.exec(path);
      if (!match) return new Response("", { status: 404 });
      const id = `${match[1]}.${match[2]}`;
      if (unavailable.has(id)) return new Response("Member unavailable", { status: 503 });
      const entries = versions.get(id);
      if (!entries) return new Response("", { status: 404 });
      if (match[3] === "versions") {
        if (match[2] === "common") {
          requests++;
          if (requests === 1) await Promise.race([commonRequests.promise, Bun.sleep(2000)]);
          else commonRequests.resolve();
        }
        return Response.json({
          versions: entries.map((entry) => ({ ...entry.manifest, sha256: entry.sha256, withdrawn: false })),
        });
      }
      const archive = entries.find((entry) => entry.manifest.version === match[4]);
      return archive ? new Response(archive.bytes) : new Response("", { status: 404 });
    },
  });
  const handle = await createTestApp({
    databasePath: ":memory:",
    storageRoot: join(root, "storage"),
    release: { source: "registry", ref: `psx:${registry.url.origin}` },
  });
  try {
    await run({
      handle,
      root,
      publish,
      unavailable,
      createProject: async (setup = true) => {
        const project = await handle.deps.projectService.create({ name: "Pack project" });
        const folder = join(root, project.id);
        await mkdir(folder);
        await handle.deps.workspaceService.ensureDefault({
          project_id: project.id,
          root_path: folder,
          name: "Project folder",
        });
        if (setup) await setupProjectExtensions(handle.deps, project.id, false);
        return project.id;
      },
    });
  } finally {
    await handle.close();
    await registry.stop(true);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  }
};
