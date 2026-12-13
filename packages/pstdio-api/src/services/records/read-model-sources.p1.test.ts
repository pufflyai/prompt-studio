import { expect, test } from "bun:test";
import { access, readdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { JsonObject, RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import { hostTaskModel, readModelHostFixture } from "./read-models.fixture";

const leaf = (name: "status" | "tag"): RecordReadModelBundle => ({
  id: `${name}-definitions`,
  version: 1,
  inputs: {},
  models: {
    [name]: {
      kinds: [name],
      fields: { position: { type: "number", path: ["position"] }, body: { type: "object", path: [] } },
    },
  },
  plans: { all: { model: name, fields: ["body"], orderBy: [{ field: "position", direction: "asc" }] } },
});
const tasks = (): RecordReadModelBundle => {
  const bundle = structuredClone(hostTaskModel);
  bundle.inputs = {
    statuses: {
      type: "array",
      source: { bundle: "status-definitions", model: "status", plan: "all", field: "body", limit: 500 },
    },
  };
  return bundle;
};
const filesBelow = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true });
  const children = await Promise.all(
    entries.map((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? filesBelow(path) : [path];
    }),
  );
  return children.flat();
};
const valueFileContaining = async (home: string, marker: string) => {
  for (const path of await filesBelow(home))
    if (path.endsWith(".value") && (await readFile(path, "utf8")).includes(marker)) return path;
  throw new Error("The immutable source value was not published");
};
const sourceFixture = async (bundles = [leaf("status"), leaf("tag"), tasks()], externalInputs = false) => {
  const f = await readModelHostFixture({ admitInitial: false, externalInputs });
  await f.configure(f.owner, bundles);
  await f.records.registerKinds({ ...f.owner, kinds: { status: {}, tag: {} } });
  let sequence = 0;
  return {
    ...f,
    write(kind: "status" | "tag", id: string, value: JsonObject) {
      return f.records.forOwner(f.owner).commit({
        operationId: `source:${++sequence}`,
        edits: [{ id, kind, replace: value }],
      });
    },
  };
};

test("same-snapshot status inputs use only their one-model leaf and retain the selected old file until release", async () => {
  const f = await sourceFixture();
  try {
    await f.write("status", "open", { value: "open", position: 0, label: "source-status-old" });
    await f.write("tag", "tag", { value: "tag", position: 0, label: "source-tag-unrelated" });
    await f.seed(f.owner, "ticket", { id: "T", status: "open", position: "0", points: 2 });
    const models = f.records.forReadModels(f.owner);
    await (await models.prepare({ bundle: "tag-definitions" })).close();
    await unlink(await valueFileContaining(f.home, "source-tag-unrelated"));
    const prepared = await models.prepare({ bundle: "tasks" });
    const selected = await models.select({ binding: prepared.binding, plan: "all" });
    expect((await models.summarize({ selection: selected.selection, summary: "groups" })).groups[0]?.values).toEqual([
      "open",
    ]);
    const old = await valueFileContaining(f.home, "source-status-old");

    await f.write("status", "open", { value: "open", position: 0, label: "source-status-current" });
    const latest = await models.prepare({ bundle: "status-definitions" });
    const latestRead = await models.select({ binding: latest.binding, plan: "all" });
    expect((await models.project({ selection: latestRead.selection })).rows[0]?.fields.body).toMatchObject({
      label: "source-status-current",
    });
    expect((await readFile(old, "utf8")).includes("source-status-old")).toBe(true);
    await expect(models.validate({ at: selected.at })).rejects.toMatchObject({ code: "model_read_stale" });
    await Promise.all([latest.close(), prepared.close()]);

    await f.write("status", "open", { value: "open", position: 0, label: "source-status-next" });
    await (await models.prepare({ bundle: "status-definitions" })).close();
    await expect(access(old)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await f.close();
  }
});

test("source inputs reject unrelated models and real finite overflow before admitting their dependent profile", async () => {
  const invalid = leaf("status");
  invalid.models = { ...invalid.models, unrelated: { kinds: ["tag"], fields: { body: { type: "object", path: [] } } } };
  const f = await sourceFixture([invalid, tasks()]);
  try {
    const models = f.records.forReadModels(f.owner);
    await expect(models.prepare({ bundle: "tasks" })).rejects.toMatchObject({ code: "model_input_invalid" });
    const limited = tasks();
    limited.inputs = {
      statuses: {
        type: "array",
        source: { bundle: "status-definitions", model: "status", plan: "all", field: "body", limit: 2 },
      },
    };
    await f.configure(f.owner, [leaf("status"), limited]);
    for (let position = 0; position < 3; position++)
      await f.write("status", `s${position}`, { value: `s${position}`, position, label: `Status ${position}` });
    await expect(models.prepare({ bundle: "tasks" })).rejects.toMatchObject({ code: "model_input_invalid" });
  } finally {
    await f.close();
  }
});

const withSetting = () => {
  const bundle = tasks();
  bundle.inputs = { ...bundle.inputs, workflow: { type: "object", source: { setting: "workflow.statuses" } } };
  return bundle;
};
const oldValues = async (home: string) => {
  const values = (await filesBelow(home)).filter((path) => path.endsWith(".value"));
  const bodies = await Promise.all(values.map((path) => readFile(path, "utf8")));
  return bodies.filter((body) => body.includes("source-status-old"));
};

test("a source write during another input capture discards old bodies and cleans the partial source leases", async () => {
  const f = await sourceFixture([leaf("status"), withSetting()], true);
  try {
    await f.write("status", "open", { value: "open", position: 0, label: "source-status-old" });
    await f.seed(f.owner, "ticket", { id: "T", status: "open", position: "0" });
    await f.configureInputs(f.owner, { workflow: {} });
    f.delayInputCapture(async () => {
      f.delayInputCapture(undefined);
      await f.write("status", "open", { value: "open", position: 0, label: "source-status-current" });
    });
    const models = f.records.forReadModels(f.owner);
    await expect(models.prepare({ bundle: "tasks" })).rejects.toMatchObject({ code: "model_read_stale" });
    expect(await oldValues(f.home)).toEqual([]);
    const current = await models.prepare({ bundle: "tasks" });
    const selected = await models.select({ binding: current.binding, plan: "all" });
    expect((await models.summarize({ selection: selected.selection, summary: "groups" })).groups[0]?.values).toEqual([
      "open",
    ]);
    await current.close();
  } finally {
    await f.close();
  }
});

test("aborting a partially captured input drains its source files and permits an ordinary new preparation", async () => {
  const f = await sourceFixture([leaf("status"), withSetting()], true);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  try {
    await f.write("status", "open", { value: "open", position: 0, label: "source-status-old" });
    await f.configureInputs(f.owner, { workflow: {} });
    f.delayInputCapture(async () => {
      entered.resolve();
      await release.promise;
    });
    const controller = new AbortController();
    const models = f.records.forReadModels(f.owner);
    const pending = models.prepare({ bundle: "tasks" }, { signal: controller.signal });
    void pending.catch(() => {});
    await entered.promise;
    controller.abort(new DOMException("Capture cancelled", "AbortError"));
    release.resolve();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(await oldValues(f.home)).toEqual([]);
    f.delayInputCapture(undefined);
    await (await models.prepare({ bundle: "tasks" })).close();
  } finally {
    release.resolve();
    await f.close();
  }
});

test("manager shutdown drains a watched binding and its retained source files before closing the Store", async () => {
  const f = await sourceFixture([leaf("status"), tasks()]);
  try {
    await f.write("status", "open", { value: "open", position: 0, label: "source-status-old" });
    const models = f.records.forReadModels(f.owner);
    const prepared = await models.prepare({ bundle: "tasks" });
    const watch = models.watch(
      { binding: prepared.binding, plan: "all" },
      {
        next() {},
        error(error) {
          throw error;
        },
      },
    );
    await watch.ready;
    expect(await oldValues(f.home)).toHaveLength(1);
    await f.records.close();
    await watch.closed;
    expect(await oldValues(f.home)).toEqual([]);
    await expect(models.prepare({ bundle: "tasks" })).rejects.toThrow("closed");
  } finally {
    await f.close();
  }
});
