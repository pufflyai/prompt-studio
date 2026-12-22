import { expect, spyOn, test } from "bun:test";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { membershipDefinition, membershipFixture } from "./membership.fixture";
import { navigationMembershipDefinition } from "./membership-navigation.fixture";
import { ModelValueIO } from "./value-file-io";

const rows = [
  { item: "planner:a", value: { id: "A", position: "a", aliases: ["old"] } },
  { item: "planner:b", value: { id: "B", position: "b", aliases: ["old"] } },
];

const holdNextValue = () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const original = ModelValueIO.prototype.publish;
  let blocked = false;
  const spy = spyOn(ModelValueIO.prototype, "publish").mockImplementation(async function (this: ModelValueIO, ...args) {
    if (!blocked) {
      blocked = true;
      entered.resolve();
      await release.promise;
    }
    return original.apply(this, args);
  });
  return {
    entered: entered.promise,
    release: () => {
      release.resolve();
      spy.mockRestore();
    },
  };
};

test("membership witnesses fence source/order changes, rebuild a missing selected file and survive cold reopen", async () => {
  const f = await membershipFixture(rows);
  try {
    const original = await f.select(["old"]);
    await f.engine.project({ selection: original.selection });
    await f.put("planner:b", { id: "B", position: "0", aliases: ["old", null] });
    await expect(f.engine.project({ selection: original.selection })).rejects.toMatchObject({
      code: "model_read_stale",
    });
    const ordered = await f.select(["old"]);
    expect((await f.engine.project({ selection: ordered.selection })).rows.map((row) => row.id)).toEqual([
      "planner:b",
      "planner:a",
    ]);
    const ref = new ModelValueIO(join(f.home, "values")).snapshot(["old", null]).ref;
    await unlink(join(f.home, "values", ref.sha256.slice(0, 2), `${ref.sha256}.value`));
    await expect(f.engine.project({ selection: ordered.selection })).rejects.toMatchObject({ code: "model_not_ready" });
    const repaired = await f.select(["old"]);
    expect((await f.engine.project({ selection: repaired.selection })).rows[0].fields.aliases).toEqual(["old", null]);
    await Promise.all([original.close(), ordered.close(), repaired.close()]);
    await f.reopen();
    const cold = await f.select(["old"]);
    expect((await f.engine.project({ selection: cold.selection })).rows.map((row) => row.id)).toEqual([
      "planner:b",
      "planner:a",
    ]);
    await f.put("planner:b", { id: "B", position: "0", aliases: null });
    const removed = await f.select(["old"]);
    expect((await f.engine.project({ selection: removed.selection })).rows.map((row) => row.id)).toEqual(["planner:a"]);
    await Promise.all([cold.close(), removed.close()]);
  } finally {
    await f.close();
  }
});

test("a source edit during actual value preparation cannot publish an old membership attempt at the pinned read", async () => {
  const f = await membershipFixture(rows, navigationMembershipDefinition);
  let held: ReturnType<typeof holdNextValue> | undefined;
  try {
    const prepared = await f.engine.prepare({ bundle: "navigation" });
    const seed = await f.engine.select({ binding: prepared.binding, plan: "byLogicalIds", args: { ids: ["A"] } });
    held = holdNextValue();
    const selecting = f.engine
      .select({ binding: prepared.binding, plan: "dependencies", args: { refs: ["old"] }, at: seed.at })
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    await held.entered;
    await f.put("planner:a", { id: "A", position: "z", aliases: ["new"] });
    held.release();
    held = undefined;
    expect(await selecting).toMatchObject({ code: "model_read_stale" });
    const fresh = await f.engine.select({ binding: prepared.binding, plan: "dependencies", args: { refs: ["old"] } });
    expect(
      (await f.engine.project({ selection: fresh.selection, fields: ["logical"] })).rows.map((row) => row.id),
    ).toEqual(["planner:b"]);
    expect(
      f.store.idx.db.query<{ n: number }, []>("SELECT count(*) AS n FROM rm_member_attempts WHERE state<>1").get()?.n,
    ).toBe(0);
    await prepared.close();
  } finally {
    held?.release();
    await f.close();
  }
});

test("final-root close drains a held membership preparation before retiring its owned metadata", async () => {
  const f = await membershipFixture(rows);
  let held: ReturnType<typeof holdNextValue> | undefined;
  let closing: Promise<void> | undefined;
  let selecting: Promise<unknown> | undefined;
  try {
    const prepared = await f.engine.prepareRevision(
      f.engine.validateDefinition(membershipDefinition),
      {},
      { admit: false },
    );
    held = holdNextValue();
    selecting = f.engine
      .select({ binding: prepared.binding, plan: "dependencies", args: { refs: ["old"] } })
      .catch((error: unknown) => error);
    await held.entered;
    let closed = false;
    closing = prepared.close().then(() => {
      closed = true;
    });
    for (let turn = 0; turn < 4; turn++) await new Promise<void>((resolve) => setImmediate(resolve));
    expect(closed).toBe(false);
    held.release();
    held = undefined;
    await closing;
    expect(await selecting).toBeInstanceOf(Error);
    await f.engine.collectValues();
    expect(f.store.idx.db.query<{ n: number }, []>("SELECT count(*) AS n FROM rm_member_heads").get()?.n).toBe(0);
    expect(f.store.get("planner:a")?.val.aliases).toEqual(["old"]);
  } finally {
    held?.release();
    await selecting;
    await closing;
    await f.close();
  }
});

test("closing one context preserves the shared membership job owned by another live context", async () => {
  const definition = {
    ...structuredClone(membershipDefinition),
    inputs: { marker: { type: "string", source: "parameter" } },
  };
  const f = await membershipFixture(rows, definition);
  let held: ReturnType<typeof holdNextValue> | undefined;
  try {
    const parsed = f.engine.validateDefinition(definition);
    const a = await f.engine.prepareRevision(parsed, { parameters: { marker: "A" } }, { admit: false });
    const b = await f.engine.prepareRevision(parsed, { parameters: { marker: "B" } }, { admit: false });
    held = holdNextValue();
    const first = f.engine
      .select({ binding: a.binding, plan: "dependencies", args: { refs: ["old"] } })
      .catch((error: unknown) => error);
    await held.entered;
    let settled = false;
    const second = f.engine.select({ binding: b.binding, plan: "dependencies", args: { refs: ["old"] } });
    void second.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    await a.close();
    expect(settled).toBe(false);
    held.release();
    held = undefined;
    const selected = await second;
    expect(await first).toBeInstanceOf(Error);
    expect((await f.engine.project({ selection: selected.selection })).rows).toHaveLength(2);
    await b.close();
  } finally {
    held?.release();
    await f.close();
  }
});

test("a real final-head SQL failure rolls back publication and resumes after the storage repair", async () => {
  const definition = {
    ...structuredClone(membershipDefinition),
    models: {
      ticket: {
        ...membershipDefinition.models.ticket,
        fields: { ...membershipDefinition.models.ticket.fields, extra: { type: "boolean", path: ["extra"] } },
      },
    },
    plans: { dependencies: { ...membershipDefinition.plans.dependencies, fields: ["logical", "aliases", "extra"] } },
  };
  const f = await membershipFixture(rows, definition);
  try {
    const original = await f.select(["old"]);
    await f.engine.project({ selection: original.selection, fields: ["logical"] });
    const source = f.store.get("planner:a");
    f.store.idx.db.exec(
      "CREATE TEMP TRIGGER fail_member_head BEFORE INSERT ON rm_member_heads BEGIN SELECT RAISE(ABORT,'membership storage unavailable'); END",
    );
    try {
      await expect(f.engine.project({ selection: original.selection, fields: ["extra"] })).rejects.toThrow(
        "membership storage unavailable",
      );
    } finally {
      f.store.idx.db.exec("DROP TRIGGER fail_member_head");
    }
    expect(f.store.get("planner:a")).toEqual(source);
    const next = await f.select(["old"]);
    expect((await f.engine.project({ selection: next.selection, fields: ["extra"] })).rows).toHaveLength(2);
    expect(
      f.store.idx.db.query<{ n: number }, []>("SELECT count(*) AS n FROM rm_member_attempts WHERE state<>1").get()?.n,
    ).toBe(0);
    await Promise.all([original.close(), next.close()]);
  } finally {
    await f.close();
  }
});
