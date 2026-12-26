import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveExtensionPreview } from "./isolated-extension-preview";
import { waitForSeededProject } from "./isolated-project-startup";

test("the extension watcher uses the mounted checkout and binds external sources separately", () => {
  const temp = mkdtempSync(join(tmpdir(), "extension-preview-"));
  try {
    const repo = join(temp, "project");
    const local = join(repo, "extensions", "sample");
    const external = join(temp, "project-extra");
    for (const dir of [local, external]) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: dir === external ? "@example/notes" : "notes" }));
    }
    expect(resolveExtensionPreview(repo, "/checkout", local)).toEqual({
      name: "notes",
      path: "/checkout/extensions/sample",
    });
    const outside = resolveExtensionPreview(repo, "/checkout", external);
    expect(outside.mount?.target).toBe(outside.path);
    expect(outside.mount?.source).toBe(realpathSync(external));
    expect(outside.name).toBe("notes");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("an extension preview waits for the isolated stack to finish seeding", async () => {
  const project = { id: "seeded-project", name: "Renamed preview project" };
  const orphan = { id: "orphan-project", name: "project" };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) =>
      new URL(request.url).searchParams.get("cursor") === "next+page"
        ? Response.json({ items: [project], nextCursor: null })
        : Response.json({ items: [orphan], nextCursor: "next+page" }),
  });
  const readinessMarkers = ["stale-project", project.id];
  const monitor = { isContainerRunning: () => readinessMarkers.length > 0, readContainerLogs: () => "" };
  try {
    expect(
      await waitForSeededProject(
        server.port!,
        () => undefined,
        monitor,
        () => readinessMarkers.shift(),
      ),
    ).toEqual(project);
    expect(readinessMarkers).toHaveLength(0);
  } finally {
    await server.stop(true);
  }
});
