import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveExtensionPreview } from "./isolated-extension-preview";
import { isLinkedProject, waitForSeededProject } from "./isolated-project-startup";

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

test("an extension preview waits for the seeded project's workspace link", async () => {
  const project = { id: "seeded-project", name: "project" };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => Response.json([project]),
  });
  const workspaceLinks = [{ project_id: "stale-project" }, { project_id: project.id }];
  const monitor = { isContainerRunning: () => true, readContainerLogs: () => "" };
  try {
    expect(
      await waitForSeededProject(
        server.port!,
        () => undefined,
        monitor,
        (id) => isLinkedProject(workspaceLinks.shift(), id),
      ),
    ).toEqual(project);
    expect(workspaceLinks).toHaveLength(0);
  } finally {
    await server.stop(true);
  }
});
