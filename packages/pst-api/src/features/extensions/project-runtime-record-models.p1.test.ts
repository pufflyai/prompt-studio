import { expect, test } from "bun:test";
import { setImmediate } from "node:timers/promises";
import { recordRuntimeFixture, runtimeWorkflow } from "./project-runtime-record-models.fixture";

test("the actual catalog installs its first model and owned setting source before publishing the runtime", async () => {
  const f = await recordRuntimeFixture();
  try {
    const snapshot = await f.catalog.get("p");
    const declared = await f.catalog.recordModelDeclarations.capture(f.owner);
    expect(declared.settingsContext?.definitions[0]?.default).toEqual(runtimeWorkflow);
    expect(() => f.catalog.recordModelDeclarations.checkAdmitted!(f.owner, declared.revision)).not.toThrow();
    expect(f.catalog.readPublishedSnapshot("p")).toBe(snapshot);
    await f.records.forOwner(f.owner).commit({
      operationId: "create-task",
      edits: [{ id: "one", kind: "task", replace: { id: "one", position: "a" } }],
    });
    const models = f.records.forReadModels(f.owner);
    const binding = await models.prepare({ bundle: "tasks" });
    try {
      const selected = await models.select({ binding: binding.binding, plan: "all" });
      expect((await models.project({ selection: selected.selection })).rows).toEqual([
        { id: "one", fields: { position: "a" } },
      ]);
    } finally {
      await binding.close();
      await declared.close();
    }
  } finally {
    await f.close();
  }
});

test("a setting change during actual cache admission rolls back before the new runtime becomes visible", async () => {
  const f = await recordRuntimeFixture();
  try {
    const previous = await f.catalog.get("p");
    const declared = await f.catalog.recordModelDeclarations.capture(f.owner);
    const storage = f.source.definition.storage;
    if (!storage || !("readModels" in storage)) throw new Error("Expected the fixture's record declaration");
    storage.readModels![0]!.version = 2;
    const blocked = f.pauseAdmittedDurability();
    f.catalog.invalidate({ projectId: "p", reason: "source_reloaded" });
    const refreshing = f.catalog.get("p");
    await blocked.entered;
    expect(f.catalog.readPublishedSnapshot("p")).toBeNull();
    expect(blocked.pending()).toEqual([{ phase: "heads_applied" }]);
    const candidateHeads = blocked.heads();
    await f.setWorkflow({ ...runtimeWorkflow, completedStatusIds: ["changed-during-admission"] });
    blocked.release();
    const retained = await refreshing;
    expect(retained.generation).toBe(previous.generation);
    expect(retained.stale?.code).toBe("extension_runtime_load_failed");
    expect(blocked.heads()).not.toEqual(candidateHeads);
    expect(blocked.pending()).toEqual([]);
    expect(() => f.catalog.recordModelDeclarations.checkAdmitted!(f.owner, declared.revision)).not.toThrow();
    // A later explicit read can prepare the same candidate against the now-stable setting value.
    const current = await f.catalog.recordModelDeclarations.capture(f.owner);
    expect(current.bundles[0]?.version).toBe(2);
    expect(() => f.catalog.recordModelDeclarations.check(f.owner, declared.revision)).toThrow();
    await current.close();
    await declared.close();
  } finally {
    await f.close();
  }
});

test("closing the actual catalog retires its source authority before Records teardown", async () => {
  const f = await recordRuntimeFixture();
  try {
    await f.catalog.get("p");
    const declared = await f.catalog.recordModelDeclarations.capture(f.owner);
    await f.catalog.close();
    expect(() => f.catalog.recordModelDeclarations.check(f.owner, declared.revision)).toThrow();
    await expect(f.catalog.get("p")).rejects.toThrow("closed");
    await expect(f.catalog.getSourcesRuntime([f.installed])).rejects.toThrow("closed");
    await declared.close();
  } finally {
    await f.close();
  }
});

test("catalog shutdown drains a source load outside a project snapshot before completing", async () => {
  const f = await recordRuntimeFixture();
  const blocked = f.pauseNextSourceLoad();
  try {
    const loading = f.catalog.getSourcesRuntime([f.installed]);
    await blocked.entered;
    let closed = false;
    const closing = f.catalog.close().then(() => {
      closed = true;
    });
    await setImmediate();
    expect(closed).toBe(false);
    blocked.release();
    await expect(loading).rejects.toThrow("closed");
    await closing;
  } finally {
    blocked.release();
    await f.close();
  }
});

test("disabling an actual provider admits an explicit empty catalog and removes its cache heads", async () => {
  const f = await recordRuntimeFixture();
  try {
    await f.catalog.get("p");
    await f.records.forOwner(f.owner).commit({
      operationId: "retained-task",
      edits: [{ id: "one", kind: "task", replace: { id: "one", position: "a" } }],
    });
    const blocked = f.pauseAdmittedDurability();
    f.local.extensions.setEnabled("p", f.installed.id, false);
    f.catalog.invalidate({ projectId: "p", reason: "enablement_changed" });
    const removing = f.catalog.get("p");
    await blocked.entered;
    expect(blocked.heads()).toEqual([]);
    expect(f.catalog.readPublishedSnapshot("p")).toBeNull();
    blocked.release();
    await removing;
    expect(blocked.pending()).toEqual([]);
    const removed = await f.catalog.recordModelDeclarations.capture(f.owner);
    expect(removed.bundles).toEqual([]);
    await expect(f.records.forReadModels(f.owner).prepare({ bundle: "tasks" })).rejects.toThrow("Undeclared");
    expect((await f.records.forOwner(f.owner).get("one"))?.value).toEqual({ id: "one", position: "a" });
    await removed.close();
  } finally {
    await f.close();
  }
});

test("an enabled source with invalid declarations cannot authorize an empty catalog", async () => {
  const f = await recordRuntimeFixture();
  try {
    const storage = f.source.definition.storage;
    if (!storage || !("readModels" in storage)) throw new Error("Expected the fixture's record declaration");
    storage.readModels![0]!.models.task!.kinds = ["undeclared-kind"];
    const snapshot = await f.catalog.get("p");
    expect(snapshot.runtime.diagnostics.some(({ severity }) => severity === "error")).toBe(true);
    await expect(f.catalog.recordModelDeclarations.capture(f.owner)).rejects.toThrow("model_source_changed");
  } finally {
    await f.close();
  }
});

test("an unchanged webview refresh preserves the admitted model binding and declaration identity", async () => {
  const f = await recordRuntimeFixture();
  try {
    await f.catalog.get("p");
    const models = f.records.forReadModels(f.owner);
    const binding = await models.prepare({ bundle: "tasks" });
    const declared = await f.catalog.recordModelDeclarations.capture(f.owner);
    try {
      f.catalog.invalidate({ projectId: "p", reason: "webviews_built" });
      await f.catalog.get("p");
      expect(() => f.catalog.recordModelDeclarations.check(f.owner, declared.revision)).not.toThrow();
      const selected = await models.select({ binding: binding.binding, plan: "all" });
      expect((await models.project({ selection: selected.selection })).rows).toEqual([]);
    } finally {
      await binding.close();
      await declared.close();
    }
  } finally {
    await f.close();
  }
});

test("closing during a dirty runtime refresh rejects both project and declaration reads", async () => {
  const f = await recordRuntimeFixture();
  try {
    await f.catalog.get("p");
    const storage = f.source.definition.storage;
    if (!storage || !("readModels" in storage)) throw new Error("Expected the fixture's record declaration");
    storage.readModels![0]!.version = 2;
    const blocked = f.pauseNextSourceLoad();
    f.catalog.invalidate({ projectId: "p", sourcePath: f.installed.source_path, reason: "source_reloaded" });
    const refreshing = f.catalog.get("p").catch((error: unknown) => error);
    await blocked.entered;
    const captured = f.catalog.recordModelDeclarations.capture(f.owner).catch((error: unknown) => error);
    const closing = f.catalog.close();
    blocked.release();
    await closing;
    expect([await refreshing, await captured].map((result) => result instanceof Error)).toEqual([true, true]);
    expect(f.catalog.readPublishedSnapshot("p")).toBeNull();
  } finally {
    await f.close();
  }
});

test("durable declaration publication wakes a model watch that completed its earlier invalidation read", async () => {
  const f = await recordRuntimeFixture();
  const errors: unknown[] = [];
  let stop = async () => {};
  try {
    await f.catalog.get("p");
    const models = f.records.forReadModels(f.owner);
    const binding = await models.prepare({ bundle: "tasks" });
    const refreshedOld = Promise.withResolvers<void>();
    let deliveries = 0;
    const watch = models.watch(
      { binding: binding.binding, plan: "all" },
      {
        next() {
          if (++deliveries > 1) refreshedOld.resolve();
        },
        error: (error) => errors.push(error),
      },
    );
    stop = async () => {
      await watch.close();
      await binding.close();
    };
    await watch.ready;
    const storage = f.source.definition.storage;
    if (!storage || !("readModels" in storage)) throw new Error("Expected the fixture's record declaration");
    storage.readModels![0]!.version = 2;
    const blocked = f.pauseAdmittedDurability();
    f.catalog.invalidate({ projectId: "p", reason: "source_reloaded" });
    const refreshing = f.catalog.get("p");
    await blocked.entered;
    await refreshedOld.promise;
    expect(errors).toEqual([]);
    blocked.release();
    await refreshing;
    await setImmediate();
    expect(errors).toMatchObject([{ code: "model_source_changed" }]);
    await watch.closed;
  } finally {
    await stop();
    await f.close();
  }
});
