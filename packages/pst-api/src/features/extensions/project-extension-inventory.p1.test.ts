import { expect, spyOn } from "bun:test";
import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { withBackgroundPreparation } from "pst-extensions";
import { withPreparationContinuation } from "pst-extensions/preparation-client";
import { expectRejection } from "../../test-utils/expect-rejection";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { testProjectHome } from "../../test-utils/test-project-home";
import { writeExtension } from "./default-extensions-test-fixtures";
import * as preparation from "./extension-preparation";
import { listProjectExtensionInventory } from "./project-extension-inventory";

testProjectHome(
  "inventory change checks leave a live frontend continuation admitted and still detect unadopted edits",
  async ({ home, open, mode }) => {
    if (mode.storage === "records") openSqliteDatabase({ home, experimental: true }).close();
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify(["base-themes"]);
    const source = join(home, "extensions/base-themes");
    writeExtension(source, "base-themes", undefined, `^${mode.apiVersion}`);
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    const release = Promise.withResolvers<void>();
    let continuation: Promise<unknown> | undefined;
    let inventory: ReturnType<typeof listProjectExtensionInventory> | undefined;
    try {
      handle = await open();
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
    }
  },
);

testProjectHome(
  "listing again reads no unchanged source and still shows an edit on the next listing",
  async ({ home, open, mode }) => {
    if (mode.storage === "records") openSqliteDatabase({ home, experimental: true }).close();
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify(["base-themes"]);
    const source = join(home, "extensions/base-themes");
    writeExtension(source, "base-themes", undefined, `^${mode.apiVersion}`);
    const runs = spyOn(preparation, "runExtensionPreparation");
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    try {
      handle = await open();
      const response = await handle.app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name: "Inventory" })),
      });
      const { id } = (await response.json()) as { id: string };
      // Each listing owns its signal, so background source checks never count toward a listing.
      const list = async () => {
        const { signal } = new AbortController();
        const { extensions } = await listProjectExtensionInventory(handle!.deps, id, signal);
        const hashed = runs.mock.calls.filter(
          ([task, , options]) => task === "source.hash" && options?.signal === signal,
        );
        return { updateAvailable: extensions[0]!.updateAvailable, hashed: hashed.length };
      };

      expect(await list()).toEqual({ updateAvailable: false, hashed: 1 });
      expect(await list()).toEqual({ updateAvailable: false, hashed: 0 });
      await writeFile(join(source, "edited.txt"), "unadopted edit");
      expect(await list()).toEqual({ updateAvailable: true, hashed: 1 });
      expect(await list()).toEqual({ updateAvailable: true, hashed: 0 });
    } finally {
      runs.mockRestore();
      await handle?.close();
    }
  },
);

testProjectHome(
  "PSX clients receive registry icons and legacy clients retain a type-safe empty marketplace",
  async ({ open }) => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
    const server = Bun.serve({
      port: 0,
      fetch: () => new Response(svg, { headers: { "content-type": "image/svg+xml" } }),
    });
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    try {
      handle = await open();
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
      expect((await listProjectExtensionInventory(handle.deps, project.id)).marketplace).toEqual([]);
      const inventory = await listProjectExtensionInventory(handle.deps, project.id, undefined, true);
      expect(inventory.marketplace[0]!.origin.kind).toBe("registry");
      expect(inventory.marketplace[0]!.icon).toBe(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
    } finally {
      await handle?.close();
      await server.stop();
    }
  },
);

// Windows and root ignore these permission bits.
if (process.platform !== "win32" && process.getuid?.() !== 0) {
  testProjectHome(
    "one unreadable extension folder is reported on its own row and the others stay listed",
    async ({ home, open, mode }) => {
      if (mode.storage === "records") openSqliteDatabase({ home, experimental: true }).close();
      process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify(["base-themes", "denied-tool"]);
      const denied = join(home, "extensions/denied-tool");
      writeExtension(join(home, "extensions/base-themes"), "base-themes", undefined, `^${mode.apiVersion}`);
      writeExtension(denied, "denied-tool", undefined, `^${mode.apiVersion}`);
      const handle = await open();
      try {
        const response = await handle.app.request("/v1/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(folderProjectInput({ name: "Inventory" })),
        });
        const { id } = (await response.json()) as { id: string };
        await chmod(denied, 0o000);
        const listed = await handle.app.request(`/v1/projects/${id}/extensions`);
        expect(listed.status).toBe(200);
        const { extensions } = (await listed.json()) as { extensions: { installName: string }[] };
        const row = (name: string) => extensions.find(({ installName }) => installName === name);
        expect(row("base-themes")).toMatchObject({ status: "loaded" });
        expect(row("denied-tool")).toMatchObject({
          status: "error",
          lastError: { code: "extension_folder_denied", message: expect.stringContaining(denied) },
        });
      } finally {
        await chmod(denied, 0o755);
        await handle.close();
      }
    },
  );
}
