import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withBackgroundPreparation } from "pstdio-extensions";
import { withPreparationContinuation } from "pstdio-extensions/preparation-client";
import { createTestApp } from "../../test-utils/create-test-app";
import { expectRejection } from "../../test-utils/expect-rejection";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { writeExtension } from "./default-extensions-test-fixtures";
import { listProjectExtensionInventory } from "./project-extension-inventory";

test("inventory change checks leave a live frontend continuation admitted and still detect unadopted edits", async () => {
  const root = await mkdtemp(join(tmpdir(), "extension-inventory-admission-"));
  const previous = { home: process.env.PSTDIO_HOME, defaults: process.env.PSTDIO_DEFAULT_EXTENSIONS };
  process.env.PSTDIO_HOME = join(root, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify(["base-themes"]);
  const source = join(root, "home/extensions/base-themes");
  writeExtension(source, "base-themes");
  let handle: Awaited<ReturnType<typeof createTestApp>> | undefined;
  const release = Promise.withResolvers<void>();
  let continuation: Promise<unknown> | undefined;
  let inventory: ReturnType<typeof listProjectExtensionInventory> | undefined;
  try {
    handle = await createTestApp({ databasePath: ":memory:", storageRoot: join(root, "storage") });
    const response = await handle.app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Inventory" })),
    });
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    await writeFile(join(source, "edited.txt"), "unadopted edit");
    continuation = withPreparationContinuation(() => withBackgroundPreparation(() => release.promise));
    inventory = listProjectExtensionInventory(handle.deps, id);
    expect(await Promise.race([inventory.then(() => "interrupted"), Bun.sleep(100).then(() => "admitted")])).toBe(
      "admitted",
    );
    const [{ installedSource }] = await handle.deps.extensionService.listProjectExtensionInstances(id);
    await handle.deps.installedExtensionSourcesService.updateLoadState(installedSource!.id, {
      status: "error",
      last_error_json: { message: "Current frontend diagnostic" },
    });
    release.resolve();
    expect((await inventory).extensions.find((entry) => entry.installName === "base-themes")?.updateAvailable).toBe(
      true,
    );
    expect((await inventory).extensions[0]).toMatchObject({
      status: "error",
      author: { kind: "self" },
      lastError: { message: "Current frontend diagnostic" },
    });
    const cancelled = new AbortController();
    cancelled.abort(new Error("Inventory request closed"));
    await expectRejection(listProjectExtensionInventory(handle.deps, id, cancelled.signal)).toThrow(
      "Inventory request closed",
    );
  } finally {
    release.resolve();
    await continuation;
    await inventory;
    await handle?.close();
    if (previous.home === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previous.home;
    if (previous.defaults === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
    else process.env.PSTDIO_DEFAULT_EXTENSIONS = previous.defaults;
    await rm(root, { recursive: true, force: true });
  }
});

test("legacy catalog results resolve SVG bytes against their original registry provenance", async () => {
  const root = await mkdtemp(join(tmpdir(), "legacy-catalog-icons-"));
  const previous = { home: process.env.PSTDIO_HOME, defaults: process.env.PSTDIO_DEFAULT_EXTENSIONS };
  process.env.PSTDIO_HOME = join(root, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  const server = Bun.serve({
    port: 0,
    fetch: () => new Response(svg, { headers: { "content-type": "image/svg+xml" } }),
  });
  let handle: Awaited<ReturnType<typeof createTestApp>> | undefined;
  try {
    handle = await createTestApp({ databasePath: ":memory:", storageRoot: join(root, "storage") });
    const created = await handle.app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Legacy icons" })),
    });
    const project = await created.json();
    handle.deps.extensionUpgradeService!.getCatalog = async () => ({
      version: 1,
      extensions: [
        {
          extensionId: "pstdio.harness-pi",
          installName: "harness-pi",
          displayName: "Pi",
          description: "",
          default: false,
          icon: `${server.url.origin}/api/pstdio/harness-pi/1.0.0/icon`,
          origin: {
            kind: "registry",
            url: server.url.origin,
            path: "pstdio.harness-pi",
            ref: `psx:${server.url.origin}`,
          },
        },
      ],
    });
    const inventory = await listProjectExtensionInventory(handle.deps, project.id);
    expect(inventory.marketplace[0]!.origin.kind).toBe("git");
    expect(inventory.marketplace[0]!.icon).toBe(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
  } finally {
    await handle?.close();
    await server.stop();
    if (previous.home === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previous.home;
    if (previous.defaults === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
    else process.env.PSTDIO_DEFAULT_EXTENSIONS = previous.defaults;
    await rm(root, { recursive: true, force: true });
  }
});

test("operator catalogs preview the same Coding members as installation", async () => {
  const root = await mkdtemp(join(tmpdir(), "operator-packs-"));
  const handle = await createTestApp({ databasePath: ":memory:", storageRoot: join(root, "storage") });
  try {
    const project = await handle.deps.projectService.create({ name: "Pack previews" });
    const extensionPack = ["pstdio.artifacts", "pstdio.pstdio-skill-browser", "pstdio.planner"];
    const pack = {
      displayName: "Code",
      description: "",
      default: false,
      extensionPack,
      origin: { kind: "git" as const, url: "https://example.com/tools", path: "tools", ref: "main" },
    };
    handle.deps.extensionUpgradeService!.getCatalog = async () => ({
      version: 1,
      extensions: [
        { ...pack, installName: "coding", extensionId: "pstdio.code" },
        { ...pack, installName: "code", publisher: "pstdio" },
        { ...pack, installName: "pstdio.code" },
        { ...pack, installName: "alice.code" },
      ],
    });
    const inventory = await listProjectExtensionInventory(handle.deps, project.id);
    expect(inventory.marketplace.map((entry) => entry.extensionPack)).toEqual([
      ["pstdio.planner"],
      ["pstdio.planner"],
      ["pstdio.planner"],
      extensionPack,
    ]);
  } finally {
    await handle.close();
    await rm(root, { recursive: true, force: true });
  }
});
