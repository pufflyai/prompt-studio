import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { packExtensionSource } from "pstdio-extensions/distribution";
import { createTestApp } from "../../test-utils/create-test-app";
import { setupProjectExtensions } from "../projects/project-extension-setup";

const withPacks = async (
  run: (fixture: {
    handle: Awaited<ReturnType<typeof createTestApp>>;
    createProject: () => Promise<string>;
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
  for (const name of ["code", "planning", "common"]) {
    const dir = join(root, name);
    await mkdir(dir);
    await Bun.write(
      join(dir, "package.json"),
      JSON.stringify({
        name,
        publisher: "alice",
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: `^${EXTENSION_API_VERSION}` },
        ...(name !== "common" ? { extensionPack: ["alice.common"] } : {}),
      }),
    );
    await Bun.write(join(dir, "extension.ts"), "export default {};");
    packages.set(`alice.${name}`, await packExtensionSource(dir));
  }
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
      const match = /^\/api\/([^/]+)\/([^/]+)\/(versions|1.0.0\/file)$/.exec(path);
      const packed = match && packages.get(`${match[1]}.${match[2]}`);
      if (!match || !packed) return new Response("", { status: 404 });
      if (match[3] === "versions") {
        if (match[2] === "common") {
          requests++;
          if (requests === 1) await Promise.race([commonRequests.promise, Bun.sleep(2000)]);
          else commonRequests.resolve();
        }
        return Response.json({ versions: [{ ...packed.manifest, sha256: packed.sha256, withdrawn: false }] });
      }
      return new Response(packed.bytes);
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
      createProject: async () => {
        const project = await handle.deps.projectService.create({ name: "Pack project" });
        const folder = join(root, project.id);
        await mkdir(folder);
        await handle.deps.workspaceService.ensureDefault({
          project_id: project.id,
          root_path: folder,
          name: "Project folder",
        });
        await setupProjectExtensions(handle.deps, project.id, false);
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

test("concurrent pack selections install shared members once", () =>
  withPacks(async ({ handle, createProject }) => {
    const projectId = await createProject();
    const jobs = ["alice.code", "alice.planning"].map((id) =>
      handle.deps.extensionInstallations.enqueue({ installName: id, extensionId: id, displayName: id, projectId }),
    );
    const results = await Promise.allSettled(jobs.map((job) => handle.deps.extensionInstallations.wait(job.id)));
    expect(results.map(({ status }) => status)).toEqual(["fulfilled", "fulfilled"]);
    const instances = await handle.deps.extensionService.listProjectExtensionInstances(projectId);
    expect(instances.filter(({ installedSource }) => installedSource.extension_id === "alice.common")).toHaveLength(1);
  }));

test("enabling an installed pack in another project installs its members there", () =>
  withPacks(async ({ handle, createProject }) => {
    const first = await createProject();
    const job = handle.deps.extensionInstallations.enqueue({
      installName: "alice.code",
      extensionId: "alice.code",
      displayName: "Code",
      projectId: first,
    });
    await handle.deps.extensionInstallations.wait(job.id);
    const source = (await handle.deps.extensionService.getInstalledSource("alice.code"))!;
    const second = await createProject();
    const response = await handle.app.request(
      `/v1/projects/${second}/extensions/installed/${source.install_name}/enable`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          displayName: source.display_name,
          extensionId: source.extension_id,
          manifest: source.manifest_json,
          name: "code",
          sourceKind: source.source_kind,
          sourcePath: source.source_path,
          sourceRef: source.source_ref,
          sourceHash: source.source_hash,
          version: source.version,
        }),
      },
    );
    expect(response.status).toBe(200);
    expect(
      (await handle.deps.extensionService.listProjectExtensionInstances(second))
        .filter(({ instance }) => instance.enabled)
        .map(({ installedSource }) => installedSource.extension_id),
    ).toContain("alice.common");
  }));

test("the Extensions enable toggle installs a pack's members in the selected project", () =>
  withPacks(async ({ handle, createProject }) => {
    const first = await createProject();
    const job = handle.deps.extensionInstallations.enqueue({
      installName: "alice.code",
      extensionId: "alice.code",
      displayName: "Code",
      projectId: first,
    });
    await handle.deps.extensionInstallations.wait(job.id);
    const second = await createProject();
    const pack = (await handle.deps.extensionService.listProjectExtensionInstances(second)).find(
      ({ installedSource }) => installedSource.extension_id === "alice.code",
    )!;
    expect(pack.instance.enabled).toBe(false);
    const response = await handle.app.request(`/v1/projects/${second}/extensions/${pack.instance.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
    expect(response.status).toBe(200);
    expect(
      (await handle.deps.extensionService.listProjectExtensionInstances(second)).find(
        ({ installedSource }) => installedSource.extension_id === "alice.common",
      )?.instance.enabled,
    ).toBe(true);
  }));
