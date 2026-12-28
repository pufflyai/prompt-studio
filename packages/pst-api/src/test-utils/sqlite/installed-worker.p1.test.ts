import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boardViewSchema } from "pst-api-contracts";
import { openCore } from "pst-db/test-fixtures";
import { closeBackendWorkers, stopExtensionPreparation } from "pst-extensions";
import { createCommandProject } from "./command-host.fixture";
import { openDispatch } from "./dispatch.fixture";
import { plannerPackagePresent } from "./planner-host.fixture";

test("a removed package cannot rely on its previous successful load", () => {
  const root = mkdtempSync(join(tmpdir(), "ps-package-"));
  try {
    expect(plannerPackagePresent(root)).toBeFalse();
    writeFileSync(join(root, "package.json"), "{}");
    expect(plannerPackagePresent(root)).toBeFalse();
    writeFileSync(join(root, "extension.ts"), "");
    expect(plannerPackagePresent(root)).toBeTrue();
    rmSync(join(root, "package.json"));
    expect(plannerPackagePresent(root)).toBeFalse();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  expect(plannerPackagePresent(root)).toBeFalse();
});

test("the worker only starts with the enabled workspace source and uses the same project after reactivation", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-install-"));
  try {
    await createCommandProject(root, 9);
    using config = openCore(root, "existing");
    const instances = config.extensionInstancesDBService;
    const [source] = await config.installedExtensionSourcesDBService.list();
    const [membership] = await instances.list({ scope_id: "p" });
    expect(source!.id).not.toBe(source!.extension_id);
    expect(membership!.installed_extension_id).toBe(source!.id);
    const id = membership!.id;
    const option = {
      owner_type: "extension_instance" as const,
      owner_id: id,
      extension_id: source!.extension_id,
      key: "automation.maxInProgress",
    };
    await config.extensionSettingsDBService.setValue({ ...option, value_json: 3 });
    const board = "boards/pstdio.planner.view.tickets/views";
    let selected: string;
    {
      await using app = await openDispatch(root);
      await app.start();
      expect(await app.automationPolicy()).toEqual({ maxInProgress: 3 });
      await app.move("row-0", "Done");
      const response = await app.views(board, "POST", {
        title: "Saved selection",
        settings: {
          viewMode: "list",
          rowGrouping: "none",
          columnGrouping: "status",
          displayProperties: ["id", "status"],
        },
        filter: { conjunction: "and", rules: [] },
        sorts: [],
      });
      const body = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(201);
      selected = boardViewSchema.parse(body).id;
      expect((await app.views(`${board}/default`, "PUT", { viewId: selected })).status).toBe(200);
      await instances.update(id, { enabled: false });
      await expect(app.start()).rejects.toThrow("Unavailable owner");
      await expect(app.get("row-0")).rejects.toThrow("Unavailable owner");
      await expect(app.move("row-0", "Ready")).rejects.toThrow("Unavailable owner");
      await expect(app.views(board, "POST", { title: "Unavailable" })).rejects.toThrow("Unavailable owner");
    }
    await expect(openDispatch(root)).rejects.toThrow("Planner source unavailable");
    await instances.update(id, { enabled: true });
    config.db.run("UPDATE sources SET source_path=?", [join(root, "untrusted")]);
    await expect(openDispatch(root)).rejects.toThrow("Planner source unavailable");
    config.db.run("UPDATE sources SET source_path=?", [source!.source_path]);
    {
      await using reopened = await openDispatch(root);
      await reopened.start();
      expect(await reopened.automationPolicy()).toEqual({ maxInProgress: 3 });
      expect(await reopened.get("row-0")).toMatchObject({ statusId: "done" });
      expect(await (await reopened.views(`${board}/query`)).json()).toMatchObject({ defaultViewId: selected });
    }
    await config.extensionSettingsDBService.deleteValue(option);
    await expect(instances.remove(id)).rejects.toThrow("FOREIGN KEY");
    await expect(config.projectsDBService.hardDelete("p")).rejects.toThrow();
    config.db.run("UPDATE sources SET status='pending'");
    await expect(openDispatch(root)).rejects.toThrow("Planner source unavailable");
  } finally {
    await Promise.all([closeBackendWorkers(), stopExtensionPreparation()]);
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
