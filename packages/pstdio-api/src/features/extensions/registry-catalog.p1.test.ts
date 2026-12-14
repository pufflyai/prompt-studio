import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseExtensionCatalog } from "pstdio-extensions/distribution";
import { resolveCatalogIcon } from "./catalog-icon";
import { packagedExtensionCatalog } from "./extension-catalog";
import { loadRegistryCatalog } from "./registry-catalog";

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

test("registry discovery omits removed pack members from live and cached results", async () => {
  const home = await mkdtemp(join(tmpdir(), "registry-catalog-"));
  const previousHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = home;
  let offline = false;
  const server = Bun.serve({
    port: 0,
    fetch: () =>
      offline
        ? new Response(null, { status: 503 })
        : Response.json({
            items: [
              { id: "pstdio.reports", displayName: "Legacy", description: "" },
              { id: "alice.reports", displayName: "Reports", description: "" },
              {
                id: "pstdio.planning",
                displayName: "Planning",
                description: "",
                extensionPack: ["pstdio.reports", "pstdio.planner"],
              },
              {
                id: "pstdio.code",
                displayName: "Code",
                description: "",
                extensionPack: ["pstdio.pstdio-skill-browser", "pstdio.artifacts", "pstdio.workspaces"],
              },
              { id: "pstdio.artifacts", displayName: "Artifacts", description: "" },
              { id: "pstdio.pstdio-skill-browser", displayName: "Skill Browser", description: "" },
            ],
            nextCursor: null,
          }),
  });
  try {
    for (const cached of [false, true]) {
      offline = cached;
      const catalog = await loadRegistryCatalog(server.url.origin, { version: 1, extensions: [] });
      expect(catalog.extensions.map((entry) => entry.extensionId)).toEqual([
        "alice.reports",
        "pstdio.planning",
        "pstdio.code",
        "pstdio.artifacts",
        "pstdio.pstdio-skill-browser",
      ]);
      expect(catalog.extensions[2]?.extensionPack).toEqual(["pstdio.workspaces"]);
      expect(catalog.extensions[1]?.extensionPack).toEqual(["pstdio.planner"]);
      expect(catalog.extensions[1]?.description).toBe(
        packagedExtensionCatalog.extensions.find((entry) => entry.extensionId === "pstdio.planning")!.description,
      );
    }
  } finally {
    await server.stop();
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    await rm(home, { recursive: true, force: true });
  }
});
