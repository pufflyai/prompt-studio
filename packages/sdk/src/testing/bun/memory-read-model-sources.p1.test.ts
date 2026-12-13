import { expect, spyOn, test } from "bun:test";
import * as fs from "node:fs/promises";
import type { RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import { modelSettingOwner } from "./memory-model-settings.fixture";
import { noteModels, noteOptions, seedNotes, statusModels } from "./memory-read-models.fixture";
import { createMemoryRecords } from "./memory-records";

test("setting-owner revisions fence ABA and shared refresh survives one cancelled waiter", async () => {
  const settings = modelSettingOwner();
  const f = createMemoryRecords({ ...noteOptions([statusModels()]), modelInputs: settings.port });
  const release = Promise.withResolvers<void>();
  try {
    await settings.write(["open", "done"]);
    await seedNotes(f);
    const prepared = await f.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } });
    const original = await f.records.readModels.select({ binding: prepared.binding, plan: "ordered" });
    const readBody = spyOn(settings.store, "get");
    try {
      await f.records.readModels.validate({ at: original.at });
      expect(readBody).toHaveBeenCalledTimes(0);
    } finally {
      readBody.mockRestore();
    }
    const entered = Promise.withResolvers<void>();
    settings.hold(async () => {
      entered.resolve();
      await release.promise;
    });
    await settings.write(["done"]);
    const cancel = new AbortController();
    const a = f.records.readModels.select({ binding: prepared.binding, plan: "ordered" }, { signal: cancel.signal });
    const b = f.records.readModels.select({ binding: prepared.binding, plan: "ordered" });
    await entered.promise;
    cancel.abort(new Error("Cancel A"));
    await expect(a).rejects.toThrow("Cancel A");
    release.resolve();
    const current = await b;
    expect(
      (await f.records.readModels.project({ selection: current.selection })).rows.map((row) => row.fields.statusGroup),
    ).toEqual([null, "done"]);
    await settings.write(["open", "done"]);
    const metadataOnly = spyOn(settings.store, "get");
    try {
      await expect(f.records.readModels.validate({ at: original.at })).rejects.toThrow("model_read_stale");
      expect(metadataOnly).toHaveBeenCalledTimes(0);
    } finally {
      metadataOnly.mockRestore();
    }
    const fresh = await f.records.readModels.select({ binding: prepared.binding, plan: "ordered" });
    const summary = await f.records.readModels.summarize({ selection: fresh.selection, summary: "statuses" });
    expect(summary.groups.map((group) => [group.values, group.count])).toEqual([
      [["done"], 1],
      [["open"], 1],
    ]);
    await prepared.close();
    expect(settings.released).toBe(3);
  } finally {
    release.resolve();
    await f.close();
    await settings.close();
  }
});

test("same-Store definition leaves retain their real file values and refresh after source changes", async () => {
  const notes = statusModels();
  notes.inputs = {
    ...notes.inputs,
    statuses: {
      type: "array",
      source: { bundle: "status-options", model: "status", plan: "all", field: "option", limit: 2 },
    },
  };
  const leaf = {
    id: "status-options",
    version: 1,
    models: {
      status: {
        kinds: ["status"],
        fields: { id: { type: "string", role: "key", path: ["value"] }, option: { type: "object", path: [] } },
      },
    },
    plans: { all: { model: "status", fields: ["option"], orderBy: [{ field: "id", direction: "asc" }] } },
  } satisfies RecordReadModelBundle;
  const f = createMemoryRecords(noteOptions([notes, leaf]));
  try {
    await seedNotes(f);
    await f.records.commit({
      operationId: "options",
      edits: [
        { id: "status-open", kind: "status", replace: { value: "open", label: "Open" } },
        { id: "status-done", kind: "status", replace: { value: "done", label: "Done" } },
      ],
    });
    const prepared = await f.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } });
    const first = await f.records.readModels.select({ binding: prepared.binding, plan: "ordered" });
    expect(
      (await f.records.readModels.project({ selection: first.selection })).rows.map((row) => row.fields.statusGroup),
    ).toEqual(["open", "done"]);
    await f.records.commit({
      operationId: "remove-option",
      edits: [{ id: "status-open", kind: "status", delete: true }],
    });
    await expect(f.records.readModels.validate({ at: first.at })).rejects.toThrow("model_read_stale");
    const next = await f.records.readModels.select({ binding: prepared.binding, plan: "ordered" });
    expect(
      (await f.records.readModels.project({ selection: next.selection })).rows.map((row) => row.fields.statusGroup),
    ).toEqual([null, "done"]);
    await prepared.close();
  } finally {
    await f.close();
  }
});

test("fixture close waits for its admitted actual private-file publication", async () => {
  const f = createMemoryRecords(noteOptions());
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const original = fs.open.bind(fs);
  let held = false;
  const opened = spyOn(fs, "open").mockImplementation(async (...args) => {
    const file = await original(...args);
    if (!held && String(args[0]).includes("pstdio-memory-models-") && args[1] === "wx") {
      held = true;
      entered.resolve();
      await release.promise;
    }
    return file;
  });
  let preparing: Promise<unknown> | undefined;
  let closing: Promise<void> | undefined;
  try {
    await seedNotes(f);
    preparing = f.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } }).then(
      (value) => ({ value }),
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
  } finally {
    release.resolve();
    try {
      await preparing;
      await (closing ?? f.close());
    } finally {
      opened.mockRestore();
    }
  }
});

test("empty catalogs and unsupported public members reach strict Core admission without being stripped", async () => {
  const empty = createMemoryRecords({ kinds: { note: {} } });
  const unsupported: RecordReadModelBundle = structuredClone(noteModels);
  unsupported.models.notes.hierarchy = { id: "id", parent: "status", label: "id", breadcrumb: "id", separator: "/" };
  const f = createMemoryRecords(noteOptions([unsupported]));
  try {
    await expect(empty.records.readModels.prepare({ bundle: "missing" })).rejects.toThrow("Undeclared");
    await expect(f.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } })).rejects.toMatchObject(
      { code: "model_shape_unsupported" },
    );
    await expect(f.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } })).rejects.toMatchObject(
      { code: "model_shape_unsupported" },
    );
  } finally {
    await Promise.all([empty.close(), f.close()]);
  }
});

test("actual setting-owner notifications refresh a retained model watch and stop at disposal", async () => {
  const settings = modelSettingOwner();
  const f = createMemoryRecords({ ...noteOptions([statusModels()]), modelInputs: settings.port });
  const windows: unknown[][] = [];
  const failures: unknown[] = [];
  const updated = Promise.withResolvers<void>();
  let subscription: ReturnType<typeof f.records.readModels.watch> | undefined;
  try {
    await settings.write(["open", "done"]);
    await seedNotes(f);
    const prepared = await f.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } });
    subscription = f.records.readModels.watch(
      { binding: prepared.binding, plan: "ordered", limit: 2 },
      {
        next(page) {
          const values = page.rows.map((row) => row.fields.statusGroup);
          windows.push(values);
          if (values[0] === null) updated.resolve();
        },
        error(error) {
          failures.push(error);
          updated.reject(error);
        },
      },
    );
    await subscription.ready;
    await prepared.close();
    expect(windows).toEqual([["open", "done"]]);
    await settings.write(["done"]);
    await updated.promise;
    expect(windows.at(-1)).toEqual([null, "done"]);
    await subscription.close();
    const delivered = windows.length;
    await settings.write(["open", "done"]);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(windows).toHaveLength(delivered);
    expect(failures).toEqual([]);
  } finally {
    await subscription?.close();
    await f.close();
    await settings.close();
  }
});

test("physical fixture close reports a setting snapshot cleanup failure", async () => {
  const settings = modelSettingOwner();
  const port = {
    ...settings.port,
    async capture(input: Parameters<typeof settings.port.capture>[0]) {
      const snapshot = await settings.port.capture(input);
      return {
        ...snapshot,
        async close() {
          await snapshot.close();
          throw new Error("Setting snapshot release failed");
        },
      };
    },
  };
  const f = createMemoryRecords({ ...noteOptions([statusModels()]), modelInputs: port });
  try {
    await settings.write(["open"]);
    await seedNotes(f);
    await f.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } });
    await expect(f.close()).rejects.toThrow();
    expect(settings.released).toBe(1);
  } finally {
    await f.close().catch(() => {});
    await settings.close();
  }
});

test("fixture close retains an earlier cleanup failure while another capture drains", async () => {
  const settings = modelSettingOwner();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const failed = Promise.withResolvers<void>();
  let captures = 0;
  const port = {
    ...settings.port,
    async capture(input: Parameters<typeof settings.port.capture>[0]) {
      const snapshot = await settings.port.capture(input);
      const ordinal = ++captures;
      if (ordinal === 2) {
        entered.resolve();
        await release.promise;
      }
      return {
        ...snapshot,
        async close() {
          await snapshot.close();
          if (ordinal === 1) {
            failed.resolve();
            throw new Error("Earlier snapshot release failed");
          }
        },
      };
    },
  };
  const f = createMemoryRecords({ ...noteOptions([statusModels()]), modelInputs: port });
  let pending: Promise<unknown> | undefined;
  let closing: Promise<void> | undefined;
  try {
    await settings.write(["open"]);
    await f.records.readModels.prepare({ bundle: "notes", parameters: { locale: "en" } });
    pending = f.records.readModels
      .prepare({ bundle: "notes", parameters: { locale: "en" } })
      .catch((error: unknown) => error);
    await entered.promise;
    closing = f.close();
    await failed.promise;
    await new Promise<void>((resolve) => setImmediate(resolve));
    release.resolve();
    await pending;
    await expect(closing).rejects.toThrow();
    expect(settings.released).toBe(2);
  } finally {
    release.resolve();
    await pending;
    await (closing ?? f.close()).catch(() => {});
    await settings.close();
  }
});

test("fixture close reports failed cleanup from an admitted pending capture", async () => {
  const settings = modelSettingOwner();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const port = {
    ...settings.port,
    async capture(input: Parameters<typeof settings.port.capture>[0]) {
      const snapshot = await settings.port.capture(input);
      entered.resolve();
      await release.promise;
      return {
        ...snapshot,
        async close() {
          await snapshot.close();
          throw new Error("Pending capture release failed");
        },
      };
    },
  };
  const f = createMemoryRecords({ ...noteOptions([statusModels()]), modelInputs: port });
  let pending: Promise<unknown> | undefined;
  let closing: Promise<void> | undefined;
  try {
    await settings.write(["open"]);
    pending = f.records.readModels
      .prepare({ bundle: "notes", parameters: { locale: "en" } })
      .catch((error: unknown) => error);
    await entered.promise;
    closing = f.close();
    release.resolve();
    await pending;
    await expect(closing).rejects.toThrow();
    expect(settings.released).toBe(1);
  } finally {
    release.resolve();
    await pending;
    await (closing ?? f.close()).catch(() => {});
    await settings.close();
  }
});
