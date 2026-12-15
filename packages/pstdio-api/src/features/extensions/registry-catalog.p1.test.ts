import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveCatalogIcon } from "./catalog-icon";
import { loadRegistryCatalog } from "./registry-catalog";

test("PSX reports an unavailable marketplace without a matching offline cache", async () => {
  const server = Bun.serve({ port: 0, fetch: () => new Response(null, { status: 503 }) });
  try {
    await expect(loadRegistryCatalog(server.url.origin)).rejects.toThrow("PSX");
  } finally {
    await server.stop();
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
    fetch: (request) =>
      offline || new URL(request.url).pathname !== "/api/catalog"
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
      const catalog = await loadRegistryCatalog(server.url.origin);
      expect(catalog.extensions.map((entry) => entry.extensionId)).toEqual([
        "alice.reports",
        "pstdio.planning",
        "pstdio.code",
        "pstdio.artifacts",
        "pstdio.pstdio-skill-browser",
      ]);
      expect(catalog.extensions[2]?.extensionPack).toEqual(["pstdio.workspaces"]);
      expect(catalog.extensions[1]?.extensionPack).toEqual(["pstdio.planner"]);
      expect(catalog.extensions[1]?.description).toBe("");
      await expect(loadRegistryCatalog(`${server.url.origin}/another`)).rejects.toThrow("PSX");
    }
  } finally {
    await server.stop();
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    await rm(home, { recursive: true, force: true });
  }
});
