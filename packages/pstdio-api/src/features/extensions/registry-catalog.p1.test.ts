import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseExtensionCatalog } from "pstdio-extensions/distribution";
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
