import { expect, test } from "bun:test";
import { projectCollectionItemId } from "../../data/project-record-ids";
import { noteModels, noteOptions, seedNotes } from "./memory-read-models.fixture";
import { createMemoryRecords } from "./memory-records";

test("declared memory read models provide private titles, locale pages, summaries and commit observations", async () => {
  const f = createMemoryRecords(noteOptions());
  try {
    await seedNotes(f);
    const binding = await f.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } });
    const selected = await f.records.readModels.select({ binding: binding.binding, plan: "ordered" });
    const first = await f.records.readModels.project({ selection: selected.selection, limit: 1 });
    expect(first.rows).toEqual([{ id: "one", fields: { id: "one", title: "Beta", status: "open", count: 2 } }]);
    const second = await f.records.readModels.project({ selection: selected.selection, after: first.after, limit: 1 });
    expect(second.rows.map(({ id }) => id)).toEqual(["two"]);
    expect(
      (await f.records.readModels.summarize({ selection: selected.selection, summary: "totals" })).metrics,
    ).toEqual({
      count: 5,
    });
    const titles = await f.records.readModels.select({ binding: binding.binding, plan: "titles", at: selected.at });
    expect((await f.records.readModels.project({ selection: titles.selection })).rows.map(({ id }) => id)).toEqual([
      "two",
      "one",
    ]);
    await f.records.readModels.validate({ at: selected.at });
    expect(
      await f.records.commit({
        operationId: "observed-write",
        observed: first.observed,
        conditional: true,
        edits: [{ id: "one", kind: "note", set: { "/status": "done" } }],
      }),
    ).toMatchObject({ state: "saved-locally" });
    await expect(f.records.readModels.validate({ at: selected.at })).rejects.toThrow("model_read_stale");
    await binding.close();
    await expect(f.records.readModels.select({ binding: binding.binding, plan: "ordered" })).rejects.toThrow(
      "model_closed",
    );
  } finally {
    await f.close();
  }
});

test("memory model declarations are owned snapshots and tokens stay in their fixture scope", async () => {
  const definition = structuredClone(noteModels);
  const a = createMemoryRecords(noteOptions([definition]));
  const b = createMemoryRecords(noteOptions());
  try {
    definition.plans.ordered.fields.splice(0, 4);
    await seedNotes(a);
    const prepared = await a.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } });
    const selected = await a.records.readModels.select({ binding: prepared.binding, plan: "ordered" });
    expect((await a.records.readModels.project({ selection: selected.selection })).rows[0].fields.title).toBe("Beta");
    await expect(b.records.readModels.validate({ at: selected.at })).rejects.toThrow();
    await expect(b.records.readModels.project({ selection: selected.selection })).rejects.toThrow();
    await expect(a.records.readModels.prepare({ bundle: "missing" })).rejects.toThrow("Undeclared");
    await prepared.close();
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
});

test("memory model watches retain a borrowed binding and close before initial readiness", async () => {
  const f = createMemoryRecords(noteOptions());
  try {
    const prepared = await f.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } });
    const windows: string[][] = [];
    const updated = Promise.withResolvers<void>();
    const watch = f.records.readModels.watch(
      { binding: prepared.binding, plan: "ordered", limit: 1 },
      {
        next(page) {
          windows.push(page.rows.map(({ id }) => id));
          if (windows.length === 2) updated.resolve();
        },
        error: updated.reject,
      },
    );
    await watch.ready;
    await prepared.close();
    await seedNotes(f);
    await updated.promise;
    expect(windows).toEqual([[], ["one"]]);
    await watch.close();
    await watch.closed;
    const next = await f.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } });
    const immediate = f.records.readModels.watch(
      { binding: next.binding, plan: "ordered" },
      {
        next() {
          throw new Error("Closed initial watch delivered");
        },
        error() {},
      },
    );
    await immediate.close();
    await expect(immediate.ready).rejects.toThrow();
    await next.close();
  } finally {
    await f.close();
  }
});

test("fixture physical close drains an admitted input capture and releases its snapshot", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let released = 0;
  const declaration = structuredClone(noteModels);
  const options = {
    ...noteOptions([
      {
        ...declaration,
        inputs: {
          ...declaration.inputs,
          statuses: { type: "array" as const, source: { setting: "workflow.statuses" } },
        },
      },
    ]),
    modelInputs: {
      async capture() {
        entered.resolve();
        await release.promise;
        return {
          parameters: { statuses: [] },
          revision: { version: 1 },
          async close() {
            released++;
          },
        };
      },
      check() {},
      watch() {
        return () => {};
      },
    },
  };
  const f = createMemoryRecords(options);
  let preparing: Promise<unknown> | undefined;
  let closing: Promise<void> | undefined;
  try {
    preparing = f.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } }).then(
      (prepared) => ({ prepared }),
      (error: unknown) => ({ error }),
    );
    await entered.promise;
    let closed = false;
    closing = f.close().then(() => {
      closed = true;
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(closed).toBe(false);
    release.resolve();
    await closing;
    expect(await preparing).toHaveProperty("error");
    expect(released).toBe(1);
  } finally {
    release.resolve();
    await preparing;
    await (closing ?? f.close());
  }
});

test("model watch reports an ordinary plan error and settles ready and closed", async () => {
  const f = createMemoryRecords(noteOptions());
  let subscription: ReturnType<typeof f.records.readModels.watch> | undefined;
  try {
    const prepared = await f.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } });
    const failed = Promise.withResolvers<unknown>();
    subscription = f.records.readModels.watch(
      { binding: prepared.binding, plan: "missing" },
      {
        next() {
          throw new Error("An invalid plan delivered");
        },
        error: failed.resolve,
      },
    );
    await expect(subscription.ready).rejects.toThrow();
    expect(await failed.promise).toMatchObject({ code: "model_input_invalid" });
    await subscription.closed;
    await prepared.close();
  } finally {
    await subscription?.close();
    await f.close();
  }
});

test("collection key projection rejects an alternate JSON spelling and another project", async () => {
  const projectId = 'p"π';
  const f = createMemoryRecords({
    projectId,
    kinds: { note: {} },
    readModels: [
      {
        id: "lookup",
        version: 1,
        models: {
          notes: {
            kinds: ["note"],
            fields: {
              key: {
                type: "string",
                role: "key",
                derive: { kind: "itemKey", prefix: "notes", codec: "project-collection-v1" },
              },
            },
          },
        },
        plans: { list: { model: "notes", fields: ["key"], where: { field: "key", op: "notEmpty" }, orderBy: [] } },
      },
    ],
  });
  try {
    const id = projectCollectionItemId(projectId, "notes", "😊");
    await f.records.commit({
      operationId: "import",
      edits: [id, id.replace("😊", "\\ud83d\\ude0a"), projectCollectionItemId("other", "notes", "x")].map((id) => ({
        id,
        kind: "note",
        replace: { key: "wrong" },
      })),
    });
    const models = f.records.readModels;
    const prepared = await models.prepare({ bundle: "lookup" });
    try {
      const { selection } = await models.select({ binding: prepared.binding, plan: "list" });
      expect((await models.project({ selection })).rows).toEqual([{ id, fields: { key: "😊" } }]);
    } finally {
      await prepared.close();
    }
  } finally {
    await f.close();
  }
});
