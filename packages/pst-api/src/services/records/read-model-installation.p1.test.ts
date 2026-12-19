import { expect, spyOn, test } from "bun:test";
import type { RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import { hostTaskModel, readModelHostFixture } from "./read-models.fixture";

const input = { bundle: "tasks", parameters: { statuses: ["todo", "done"] } };
const observeDecoding = () => {
  let count = 0;
  const parse = JSON.parse;
  const spy = spyOn(JSON, "parse").mockImplementation((text, reviver) => {
    if (text.includes("candidate-cache-source-probe")) count++;
    return parse(text, reviver);
  });
  return { count: () => count, close: () => spy.mockRestore() };
};
const seed = (f: Awaited<ReturnType<typeof readModelHostFixture>>) =>
  f.seed(f.owner, "one", {
    id: "one",
    status: "todo",
    position: "a",
    body: "candidate-cache-source-probe",
  });
const selectedRows = async (f: Awaited<ReturnType<typeof readModelHostFixture>>) => {
  const binding = await f.prepare();
  const models = f.records.forReadModels(f.owner);
  const selected = await models.select({ binding: binding.binding, plan: "all" });
  return (await models.project({ selection: selected.selection })).rows;
};

test("first installation prepares privately, requires actual adoption, then exposes only the published source", async () => {
  const f = await readModelHostFixture({ admitInitial: false });
  try {
    const source = await f.candidate([hostTaskModel]);
    await seed(f);
    const installation = await f.records.beginReadModelInstallation([{ owner: f.owner, capture: source.capture }]);
    try {
      const prepared = await installation.prepare(f.owner, input);
      await installation.ready([prepared]);
      await expect(f.prepare()).rejects.toThrow("model_source_changed");
      expect(() => installation.admit()).toThrow("model_source_changed");
      source.adopt();
      await installation.admit().durable;
      installation.assertAdmitted();
      await expect(f.prepare()).rejects.toThrow("model_source_changed");
      installation.finishPublished();
      source.publish();
    } finally {
      await installation.close();
      source.cancel();
    }
    const decoded = observeDecoding();
    try {
      expect(await selectedRows(f)).toHaveLength(1);
      expect(decoded.count()).toBe(0);
    } finally {
      decoded.close();
    }
  } finally {
    await f.close();
  }
});

test("an admitted private candidate rolls back to the old ready cache without reopening source bodies", async () => {
  const f = await readModelHostFixture();
  try {
    await seed(f);
    await (await f.prepare()).close();
    const source = await f.candidate([{ ...hostTaskModel, version: 2 }]);
    const installation = await f.records.beginReadModelInstallation([{ owner: f.owner, capture: source.capture }]);
    try {
      const prepared = await installation.prepare(f.owner, input);
      await installation.ready([prepared]);
      source.adopt();
      await installation.admit().durable;
      installation.assertAdmitted();
      source.restore();
      await installation.rollback().durable;
    } finally {
      await installation.close();
      source.cancel();
    }
    const decoded = observeDecoding();
    try {
      expect(await selectedRows(f)).toHaveLength(1);
      expect(decoded.count()).toBe(0);
    } finally {
      decoded.close();
    }
  } finally {
    await f.close();
  }
});

test("explicit admitted empty reconciliation retires its cache while retaining actual Records", async () => {
  const f = await readModelHostFixture();
  try {
    await seed(f);
    await (await f.prepare()).close();
    await f.configure(f.owner, []);
    await f.records.reconcileReadModels(f.owner);
    await expect(f.prepare()).rejects.toThrow("Undeclared read-model bundle");
    expect((await f.records.forOwner(f.owner).get("one"))?.value.id).toBe("one");
    await f.records.closeProject(f.owner.projectId);
    await f.configure();
    const decoded = observeDecoding();
    try {
      expect(await selectedRows(f)).toHaveLength(1);
      expect(decoded.count()).toBe(1);
    } finally {
      decoded.close();
    }
  } finally {
    await f.close();
  }
});

test("base-model readiness cannot be inferred from an empty set of prepared bindings", async () => {
  const f = await readModelHostFixture();
  const definition: RecordReadModelBundle = {
    id: "base",
    version: 1,
    models: { task: { kinds: ["task"], fields: { logical: { type: "string", role: "key", path: ["id"] } } } },
    plans: { all: { model: "task", fields: ["logical"], orderBy: [] } },
  };
  try {
    const source = await f.candidate([definition]);
    const installation = await f.records.beginReadModelInstallation([{ owner: f.owner, capture: source.capture }]);
    try {
      await expect(installation.ready([])).rejects.toThrow("model_not_ready");
      expect(() => installation.admit()).toThrow("model_not_ready");
    } finally {
      await installation.close();
      source.cancel();
    }
  } finally {
    await f.close();
  }
});

test("changed actual input revision invalidates private admission before publication", async () => {
  const f = await readModelHostFixture({ externalInputs: true });
  try {
    await seed(f);
    const definition = structuredClone(hostTaskModel);
    definition.inputs = { statuses: { type: "array", source: { setting: "statuses" } } };
    await f.configureInputs(f.owner, { statuses: ["todo", "done"] });
    const source = await f.candidate([definition]);
    const installation = await f.records.beginReadModelInstallation([{ owner: f.owner, capture: source.capture }]);
    try {
      const prepared = await installation.prepare(f.owner, { bundle: "tasks" });
      await installation.ready([prepared]);
      source.adopt();
      await installation.admit().durable;
      await f.configureInputs(f.owner, { statuses: ["done", "todo"] });
      expect(() => installation.assertAdmitted()).toThrow("model_read_stale");
      source.restore();
      await installation.rollback().durable;
    } finally {
      await installation.close();
      source.cancel();
    }
    expect((await f.records.forOwner(f.owner).get("one"))?.value.id).toBe("one");
  } finally {
    await f.close();
  }
});

test("project close drains the installation source lease before closing its actual Store", async () => {
  const f = await readModelHostFixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let closeProject: Promise<void> | undefined;
  try {
    await seed(f);
    await (await f.prepare()).close();
    const source = await f.candidate([{ ...hostTaskModel, version: 2 }]);
    const installation = await f.records.beginReadModelInstallation([{ owner: f.owner, capture: source.capture }]);
    await installation.prepare(f.owner, input);
    f.delayDeclarationClose(async () => {
      entered.resolve();
      await release.promise;
    });
    let closed = false;
    closeProject = f.records.closeProject(f.owner.projectId).then(() => {
      closed = true;
    });
    await entered.promise;
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(closed).toBe(false);
    release.resolve();
    await closeProject;
    f.delayDeclarationClose();
    await installation.close();
    source.cancel();
    const decoded = observeDecoding();
    try {
      expect(await selectedRows(f)).toHaveLength(1);
      expect(decoded.count()).toBe(0);
    } finally {
      decoded.close();
    }
  } finally {
    release.resolve();
    await closeProject;
    await f.close();
  }
});

test("all candidate layouts are checked even when an unsupported bundle would never be selected", async () => {
  const f = await readModelHostFixture();
  try {
    await seed(f);
    await (await f.prepare()).close();
    const invalid = structuredClone(hostTaskModel);
    const recipe = { ...invalid.models.task, recursiveLookup: { field: "logical" } };
    const source = await f.candidate([hostTaskModel, { ...invalid, id: "other", models: { task: recipe } }]);
    try {
      await expect(f.records.beginReadModelInstallation([{ owner: f.owner, capture: source.capture }])).rejects.toThrow(
        "Unknown model recipe member",
      );
    } finally {
      source.cancel();
    }
    const decoded = observeDecoding();
    try {
      expect(await selectedRows(f)).toHaveLength(1);
      expect(decoded.count()).toBe(0);
    } finally {
      decoded.close();
    }
  } finally {
    await f.close();
  }
});
