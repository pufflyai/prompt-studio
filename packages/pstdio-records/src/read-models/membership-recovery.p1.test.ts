import { expect, test } from "bun:test";
import { emptyRecord } from "../core/merge";
import { membershipFixture } from "./membership.fixture";

test("an ordinary interrupted posting attempt recovers from its exact current source", async () => {
  const f = await membershipFixture([
    { item: "planner:a", value: { id: "A", position: "a", aliases: ["old"] } },
    { item: "planner:b", value: { id: "B", position: "b", aliases: ["old"] } },
  ]);
  try {
    await (await f.engine.prepare({ bundle: "navigation" })).close();
    await f.pause();
    const child = Bun.spawn(
      [process.execPath, new URL("./membership-recovery.fixture.ts", import.meta.url).pathname, f.home],
      { stdout: "pipe", stderr: "pipe" },
    );
    const [exit, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect({ exit, stdout, stderr }).toEqual({
      exit: 0,
      stdout: "posting prepared; current head not published\n",
      stderr: "",
    });
    await f.reopen();
    expect(
      f.store.idx.db.query<{ n: number }, []>("SELECT count(*) AS n FROM rm_member_attempts WHERE state=0").get()?.n,
    ).toBe(1);
    expect(f.store.idx.db.query<{ n: number }, []>("SELECT count(*) AS n FROM rm_member_heads").get()?.n).toBe(0);
    const selected = await f.select(["old"]);
    expect((await f.engine.project({ selection: selected.selection })).rows.map((row) => row.id)).toEqual([
      "planner:a",
      "planner:b",
    ]);
    expect(
      f.store.idx.db.query<{ n: number }, []>("SELECT count(*) AS n FROM rm_member_attempts WHERE state<>1").get()?.n,
    ).toBe(0);
    await selected.close();
  } finally {
    await f.close();
  }
});

test("an ordinary canonical reset fences and retires the previous generation's member postings", async () => {
  const f = await membershipFixture([{ item: "planner:a", value: { id: "A", position: "a", aliases: ["old"] } }]);
  try {
    const previous = await f.select(["old"]);
    expect((await f.engine.project({ selection: previous.selection })).rows).toHaveLength(1);
    f.store.reset({
      puts: [{ ...emptyRecord("planner:b", "planner/ticket"), val: { id: "B", position: "b", aliases: ["new"] } }],
    });
    await f.store.durable();
    await expect(f.engine.project({ selection: previous.selection })).rejects.toMatchObject({
      code: "model_read_stale",
    });
    const old = await f.select(["old"]);
    expect((await f.engine.project({ selection: old.selection })).rows).toEqual([]);
    const fresh = await f.select(["new"]);
    expect((await f.engine.project({ selection: fresh.selection })).rows.map((row) => row.id)).toEqual(["planner:b"]);
    expect(f.store.idx.db.query("SELECT 1 FROM rm_member_heads WHERE item='planner:a'").get()).toBeNull();
    await Promise.all([previous.close(), old.close(), fresh.close()]);
  } finally {
    await f.close();
  }
});

test("source tombstones retire their current member heads without deleting a surviving physical duplicate", async () => {
  const f = await membershipFixture([
    { item: "planner:a", value: { id: "same", position: "a", aliases: ["old"] } },
    { item: "planner:b", value: { id: "same", position: "b", aliases: ["old"] } },
  ]);
  try {
    const first = await f.select(["old"]);
    expect((await f.engine.project({ selection: first.selection })).rows).toHaveLength(2);
    await f.remove("planner:a");
    await expect(f.engine.project({ selection: first.selection })).rejects.toMatchObject({ code: "model_read_stale" });
    const surviving = await f.select(["old"]);
    expect((await f.engine.project({ selection: surviving.selection })).rows.map((row) => row.id)).toEqual([
      "planner:b",
    ]);
    expect(f.store.idx.db.query("SELECT 1 FROM rm_member_heads WHERE item='planner:a'").get()).toBeNull();
    await Promise.all([first.close(), surviving.close()]);
  } finally {
    await f.close();
  }
});
