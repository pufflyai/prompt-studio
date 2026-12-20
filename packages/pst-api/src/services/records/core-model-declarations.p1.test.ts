import { expect, test } from "bun:test";
import { historyWorkspaceModel } from "../core-records/history/workspace-model";
import { workspaceReadsFixture } from "../core-records/history/workspace-reads.fixture";
import { coreReadModelCatalog } from "../core-records/read-model-catalog";
import { coreModelCatalogHash, coreModelKindSignature, createCoreModelDeclarations } from "./core-model-declarations";

test("the immutable full Core authority matches the reviewed catalog and checks actual complete kind metadata", async () => {
  const f = await workspaceReadsFixture();
  try {
    await f.snapshot("remote");
    const port = createCoreModelDeclarations(f.state.manager.records);
    const captured = await port.capture(f.owner());
    expect(coreModelCatalogHash).toBe("0d2ba39c95df7e0e4982ac667e308b8bf2436dc47a2069fd57e4b2f5870e1c0f");
    expect(coreModelKindSignature).toBe("a2f78b0ec1f6db03e9758190e3f584794b3ccd8b4de64de0ab207de748bf452c");
    expect(captured.bundles).toEqual(coreReadModelCatalog);
    expect(captured.settingsContext).toBeUndefined();
    port.check(f.owner(), captured.revision);
    port.checkAdmitted!(f.owner(), captured.revision);
    const stop = port.watch(f.owner(), () => {
      throw new Error("An immutable catalog changed");
    });
    stop();
    stop();
    expect(captured.close()).toBe(captured.close());
    await captured.close();
    expect(() => port.check(f.owner("other"), captured.revision)).toThrow();
    captured.bundles[0]!.id = "consumer-copy";
    const next = await port.capture(f.owner());
    expect(next.bundles[0]!.id).toBe(historyWorkspaceModel.id);
    await next.close();
    await f.state.manager.records.registerKinds({ ...f.owner(), kinds: { unexpected: {} } });
    expect(() => port.check(f.owner(), captured.revision)).toThrow(
      expect.objectContaining({ code: "model_source_changed" }),
    );
    expect(() => port.checkAdmitted!(f.owner(), captured.revision)).toThrow(
      expect.objectContaining({ code: "model_source_changed" }),
    );
  } finally {
    await f.close();
  }
});

test.each([
  true,
  false,
])("Core admission survives consumer close with extension catalog absent=%p", async (withoutCatalog) => {
  const f = await workspaceReadsFixture({ withoutCatalog });
  try {
    await f.snapshot("remote");
    const models = f.state.manager.records.forReadModels(f.owner());
    const prepared = await models.prepare({ bundle: historyWorkspaceModel.id, parameters: {} });
    const selected = await models.select({
      binding: prepared.binding,
      plan: "byId",
      args: {
        project: "p",
        user: f.owner().space.userId,
        localDevice: "receiver",
        key: "remote",
      },
    });
    expect((await models.project({ selection: selected.selection, fields: ["snapshot"], limit: 1 })).rows).toHaveLength(
      1,
    );
    await prepared.close();
    await models.validate({ at: selected.at });
    expect(f.runtimeReads).toBe(0);
    const extension = f.state.manager.records.forReadModels({ ...f.owner(), ownerId: "extension" }).prepare({
      bundle: historyWorkspaceModel.id,
      parameters: {},
    });
    if (withoutCatalog) await expect(extension).rejects.toMatchObject({ code: "model_source_changed" });
    else {
      await expect(extension).rejects.toThrow("History reads cannot depend on the extension catalog");
      expect(f.runtimeReads).toBeGreaterThan(0);
    }
    await f.state.close();
    await expect(models.validate({ at: selected.at })).rejects.toThrow();
  } finally {
    await f.close();
  }
});
