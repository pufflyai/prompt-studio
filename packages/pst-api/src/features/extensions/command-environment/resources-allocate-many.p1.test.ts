import { expect } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { testWithApp } from "../../../test-utils/test-with-app";
import { allocationApi } from "./resource-allocation.fixture";

testWithApp("an extension numbers many resources of its own kind in one call", async (open) => {
  const root = mkdtempSync(join(tmpdir(), "resource-allocate-many-"));
  const app = await open();
  try {
    const project = await app.deps.projectService.create({ name: "Bulk numbering" });
    const sourcePath = join(root, "items");
    mkdirSync(sourcePath, { recursive: true });
    const manifest = {
      name: "items",
      publisher: "example",
      version: "1.0.0",
      main: "extension.ts",
      engines: { pstdio: `^${app.deps.extensionApiMode.apiVersion}` },
    };
    writeFileSync(join(sourcePath, "package.json"), JSON.stringify(manifest));
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `export default { resourceKinds: [{id: "item", ref: {kind:"resource-kind",id:"item"}, prefix: "IT"}] };`,
    );
    await app.deps.extensionService.enableInstalledSourceForProject({
      projectId: project.id,
      sourcePath,
      sourceKind: "local_path",
      name: "items",
      installName: "items",
      extensionId: "example.items",
      displayName: "items",
      manifest,
    });
    const resources = allocationApi(app, { projectId: project.id, extensionId: "example.items" });

    const first = await resources.allocate({ kind: "item" });
    const batch = await resources.allocateMany({ kind: "item", count: 3, idPrefix: "it" });

    expect(first.shorthand).toBe("IT-1");
    expect(batch.map((item) => item.shorthand)).toEqual(["IT-2", "IT-3", "IT-4"]);
    expect(batch.every((item) => /^it_[0-9A-Za-z]{22}$/.test(item.id))).toBe(true);
    expect(
      (await resources.identityMany({ kind: "item", ids: batch.map((item) => item.id) })).map(
        (item) => item?.shorthand,
      ),
    ).toEqual(["IT-2", "IT-3", "IT-4"]);
    expect((await resources.allocate({ kind: "item" })).shorthand).toBe("IT-5");
    const limit = app.deps.extensionApiMode.storage === "legacy" ? 100 : 1000;
    await expectRejection(resources.allocateMany({ kind: "item", count: limit + 1 })).toThrow(`1 to ${limit}`);
    await expectRejection(resources.allocateMany({ kind: "other", count: 2 })).toThrow("no allocation prefix");
  } finally {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  }
});
