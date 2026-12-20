import { expect, test } from "bun:test";
import { statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compileModelBundle } from "./compiler";
import { modelFixture, ticketModel } from "./engine.fixture";
import { ModelValueUnavailable } from "./value-file-io";
import { ModelValueFiles, type RetiredModelValue } from "./value-files";
import { ModelValueState } from "./value-state";

test("a selected immutable value survives row replacement while bounded file retirement is already active", async () => {
  const f = await modelFixture();
  const files = new ModelValueFiles(join(f.home, "values"));
  const state = new ModelValueState(f.store, "planner");
  try {
    await f.prepare();
    state.initialize();
    const model = compileModelBundle("planner", ticketModel, { statuses: ["todo", "done"] }).models.tickets.id;
    const prepare = (value: string) =>
      files.prepare(value, { beforePublish: (ref, operation) => state.prepared(ref, operation) });
    const previous = await prepare("Old selected value");
    f.store.readModelPlan(() => state.replace(model, "owned-item", new Map([["logical", previous]])));
    previous.close();
    const replacement = await prepare("Current replacement value");
    const garbage = await prepare("Unreferenced value retired first");
    garbage.close();
    const retire = (candidates: readonly RetiredModelValue[]) =>
      files.retire({
        candidates: () => candidates,
        unreferenced: (entry) => state.unreferenced(entry),
        removed: (entry) => state.removed(entry),
      });
    await retire(state.preparations().filter((entry) => entry.operation === garbage.operation));

    // The first real unlink yields before the second object's liveness check.
    const sweep = retire([{ ref: garbage.ref }, { ref: previous.ref }]);
    const selected = files.lease(previous.ref);
    void selected.catch(() => {});
    f.store.readModelPlan(() => state.replace(model, "owned-item", new Map([["logical", replacement]])));
    replacement.close();
    await f.store.durable();
    await sweep;
    const lease = await selected;
    try {
      expect(lease.value).toBe("Old selected value");
      expect(files.read(replacement.ref)).toBe("Current replacement value");
    } finally {
      lease.close();
    }
    await retire([{ ref: previous.ref }]);
    expect(() => files.read(previous.ref)).toThrow(ModelValueUnavailable);
    expect(files.read(replacement.ref)).toBe("Current replacement value");
  } finally {
    await files.close();
    await f.close();
  }
});

test("repeated projections reuse verified files and republish missing or corrupt bytes", async () => {
  const f = await modelFixture();
  const root = join(f.home, "values");
  const files = new ModelValueFiles(root);

  const prepared = new Set<string>();
  const prepare = async () => {
    const entry = await files.prepare("Board title", {
      beforePublish: (_ref, operation) => {
        prepared.add(operation);
      },
    });
    try {
      expect(files.read(entry.ref)).toBe("Board title");
      return entry.ref.sha256;
    } finally {
      entry.close();
    }
  };
  try {
    const id = await prepare();
    const path = join(root, id.slice(0, 2), `${id}.value`);
    const folder = join(root, id.slice(0, 2));
    utimesSync(folder, 1000, 1000);
    await prepare();
    expect(statSync(folder).mtimeMs).toBe(1000000);
    writeFileSync(path, "corrupt");
    await prepare();
    expect(statSync(folder).mtimeMs).toBeGreaterThan(1000000);
    unlinkSync(path);
    await prepare();

    expect(prepared.size).toBe(4);
  } finally {
    await files.close();
    await f.close();
  }
});
