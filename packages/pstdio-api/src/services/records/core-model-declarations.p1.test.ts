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
    expect(coreModelCatalogHash).toBe("21ea05756bcc1a16dc6a234b70db53806db8ec00fab6519bd17bd4fd19b36880");
    expect(coreModelKindSignature).toBe("9110b0eace03f93f45adeb6e5571bb8aa9a17b7e86791a67efbbff6cf6b045b1");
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

test("normal Core admission survives consumer close for final read validation and extension absence remains unavailable", async () => {
  const f = await workspaceReadsFixture();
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
    await expect(
      f.state.manager.records.forReadModels({ ...f.owner(), ownerId: "extension" }).prepare({
        bundle: historyWorkspaceModel.id,
        parameters: {},
      }),
    ).rejects.toMatchObject({ code: "model_source_changed" });
    expect(f.runtimeReads).toBeGreaterThan(0);
    await f.state.close();
    await expect(models.validate({ at: selected.at })).rejects.toThrow();
  } finally {
    await f.close();
  }
});
