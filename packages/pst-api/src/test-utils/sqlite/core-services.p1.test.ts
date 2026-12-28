import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject, openProject } from "./planner-host.fixture";

test("local services share project visibility and publish only committed settings and project changes", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-app-"));
  try {
    await createProject(root, 2, "local");
    let identity: { environmentId: string };
    {
      using app = openProject(root, "local");
      identity = await app.start();
      const seen: string[] = [];
      app.eventBus.subscribe((e) => seen.push(`${e.table}:${e.op}`));
      const patch = async (body: unknown) =>
        app.api.request("/v1/settings", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      expect((await patch({ teams_enabled: "no" })).ok).toBeFalse();
      expect((await patch({ sessions_widget_enabled: true })).status).toBe(200);
      await expect(app.projects.delete("p")).rejects.toThrow();
      expect((await app.connect("p", "pstdio.planner").page()).rows).toHaveLength(2);
      await expect(
        app.projects.create({ id: "a", name: "Incomplete" }, async () => {
          throw Error("setup failed");
        }),
      ).rejects.toThrow("setup failed");
      expect(await app.projects.get("a")).toBeNull();
      expect(seen).toEqual(["settings:set"]);
      await app.projects.create({ id: "a", name: "Side Project" });
      await app.projects.update("a", { name: "Renamed" });
      expect(await (await app.api.request("/v1/projects/a")).json()).toMatchObject({
        name: "Renamed",
        shorthand: "SP",
      });
      expect(await app.projects.delete("a")).toBeTrue();
      expect(seen).toEqual(["settings:set", "projects:set", "projects:set", "projects:delete"]);
    }
    using reopened = openProject(root, "local");
    expect(await reopened.start()).toEqual(identity);
    expect(await (await reopened.api.request("/v1/settings")).json()).toMatchObject({
      teams_enabled: false,
      sessions_widget_enabled: true,
    });
    expect((await reopened.api.request("/v1/projects/a")).status).toBe(404);
    expect((await reopened.api.request("/v1/projects/p")).status).toBe(200);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
