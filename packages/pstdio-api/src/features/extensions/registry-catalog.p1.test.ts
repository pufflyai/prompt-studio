import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi, recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import { parseExtensionCatalog } from "pstdio-extensions/distribution";
import { resolveCatalogIcon } from "./catalog-icon";
import { loadRegistryCatalog } from "./registry-catalog";

test("registry discovery and offline caches remain bound to the app-selected extension API", async () => {
  const home = await mkdtemp(join(tmpdir(), "registry-catalog-mode-"));
  const previousHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = home;
  let online = true;
  const versions: string[] = [];
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      if (!online) return new Response("Offline", { status: 503 });
      const version = new URL(request.url).searchParams.get("apiVersion")!;
      versions.push(version);
      return Response.json({
        items: [{ id: version === "0.6.6" ? "alice.legacy" : "alice.records", displayName: version, description: "" }],
        nextCursor: null,
      });
    },
  });
  try {
    const empty = parseExtensionCatalog({ version: 1, extensions: [] });
    const [legacy, records] = await Promise.all([
      loadRegistryCatalog(server.url.origin, empty, legacyExtensionApi),
      loadRegistryCatalog(server.url.origin, empty, recordsExtensionApi),
    ]);
    expect(legacy.extensions.map((entry) => entry.extensionId)).toEqual(["alice.legacy"]);
    expect(records.extensions.map((entry) => entry.extensionId)).toEqual(["alice.records"]);
    expect(versions.sort()).toEqual(["0.6.6", "0.7.0"]);
    online = false;
    expect((await loadRegistryCatalog(server.url.origin, empty, legacyExtensionApi)).extensions).toEqual(
      legacy.extensions,
    );
    expect((await loadRegistryCatalog(server.url.origin, empty, recordsExtensionApi)).extensions).toEqual(
      records.extensions,
    );
  } finally {
    await server.stop();
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    await rm(home, { recursive: true, force: true });
  }
});

test("registry discovery preserves configured listing choices for every publisher", async () => {
  const home = await mkdtemp(join(tmpdir(), "registry-catalog-"));
  const previousHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = home;
  const server = Bun.serve({
    port: 0,
    fetch: () =>
      Response.json({
        items: ["alice.service", "pstdio.service", "bob.notes"].map((id) => ({ id, displayName: id, description: "" })),
        nextCursor: null,
      }),
  });
  try {
    const recommendations = parseExtensionCatalog({
      version: 1,
      extensions: ["alice.service", "pstdio.service"].map((id) => ({
        extensionId: id,
        installName: id,
        displayName: id,
        description: "",
        default: false,
        listed: false,
        origin: { kind: "git", url: "https://example.test/tools", path: id, ref: "{hostRelease}" },
      })),
    });
    const catalog = await loadRegistryCatalog(server.url.origin, recommendations);
    expect(catalog.extensions).toContainEqual(expect.objectContaining({ extensionId: "alice.service", listed: false }));
    expect(catalog.extensions).toContainEqual(
      expect.objectContaining({ extensionId: "pstdio.service", listed: false }),
    );
    expect(catalog.extensions).toContainEqual(expect.objectContaining({ extensionId: "bob.notes" }));
  } finally {
    await server.stop();
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    await rm(home, { recursive: true, force: true });
  }
});

test("PSX discovery renders packaged SVG bytes without accepting a local filesystem path", async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  const server = Bun.serve({
    port: 0,
    fetch: () => new Response(svg, { headers: { "content-type": "image/svg+xml" } }),
  });
  try {
    const origin = server.url.origin;
    const entry = {
      installName: "alice.tool",
      extensionId: "alice.tool",
      displayName: "Tool",
      description: "",
      icon: `${origin}/api/alice/tool/1.0.0/icon`,
      default: false,
      origin: { kind: "registry" as const, url: origin, path: "alice.tool", ref: `psx:${origin}` },
    };
    expect(await resolveCatalogIcon(entry)).toBe(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
    expect(await resolveCatalogIcon({ ...entry, icon: "./private.svg" })).toBeUndefined();
  } finally {
    await server.stop();
  }
});
