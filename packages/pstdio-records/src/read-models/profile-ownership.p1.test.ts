import { expect, spyOn, test } from "bun:test";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { dateProfileDefinition, localeProfileDefinition } from "./profile-definitions.fixture";
import { profileFixture } from "./profiles.fixture";
import { ModelValueIO } from "./value-file-io";

const currentClass = (f: Awaited<ReturnType<typeof profileFixture>>) => {
  const row = f.store.idx.db
    .query<{ key: string; gen: string; sha256: string }, []>(
      `SELECT h.key,h.gen,n.sha256 FROM rm_dictionaries h JOIN rm_dictionary_nodes n ON n.gen=h.gen
    WHERE n.uses>0 ORDER BY n.id LIMIT 1`,
    )
    .get()!;
  return { ...row, path: join(f.root, row.sha256.slice(0, 2), `${row.sha256}.value`) };
};

test("an empty date projection does not prepare its unused formatted text", async () => {
  const f = await profileFixture(dateProfileDefinition(), [{ id: "one", position: "a", createdAt: "2026-03-08" }], {
    dateViewer: { locale: "en-GB", timeZone: "UTC" },
  });
  try {
    const prepared = await f.prepare();
    const selected = await f.engine.select({ binding: prepared.binding, plan: "text" });
    const publish = spyOn(ModelValueIO.prototype, "publish");
    try {
      expect((await f.engine.project({ selection: selected.selection, limit: 0 })).rows).toEqual([]);
      expect(publish).not.toHaveBeenCalled();
    } finally {
      publish.mockRestore();
    }
    await prepared.close();
  } finally {
    await f.close();
  }
});

test("closing an unadmitted binding drains its actual profile preparation before returning", async () => {
  const definition = localeProfileDefinition();
  const f = await profileFixture(definition, [{ id: "one", title: "Ticket2", position: "a", archived: false }], {
    viewerLocale: "en",
  });
  try {
    const prepared = await f.engine.prepareRevision(
      definition,
      { parameters: { viewerLocale: "en" } },
      { admit: false },
    );
    const entered = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>();
    const original = ModelValueIO.prototype.publish;
    let blocked = false;
    const barrier = spyOn(ModelValueIO.prototype, "publish").mockImplementation(async function (
      this: ModelValueIO,
      ...args
    ) {
      if (!blocked) {
        blocked = true;
        entered.resolve();
        await release.promise;
      }
      return original.apply(this, args);
    });
    const selecting = f.engine.select({ binding: prepared.binding, plan: "all" }).then(
      () => undefined,
      (error: unknown) => error,
    );
    let closed = false;
    let closing: Promise<void> | undefined;
    try {
      await entered.promise;
      closing = prepared.close().then(() => {
        closed = true;
      });
      // One source row retires in two bounded metadata steps; let those actual yields drain.
      for (let turn = 0; turn < 4; turn++) await new Promise<void>((resolve) => setImmediate(resolve));
      expect(closed).toBe(false);
    } finally {
      release.resolve();
      barrier.mockRestore();
      await closing;
      expect(await selecting).toBeDefined();
    }
    await f.engine.collectValues();
    expect(f.store.idx.db.query<{ n: number }, []>("SELECT count(*) AS n FROM rm_profile_roots").get()?.n).toBe(0);
    expect(f.store.get("planner:000000")?.val.title).toBe("Ticket2");
  } finally {
    await f.close();
  }
});

test("an old physically leased failed generation cannot block exact repair of its current successor", async () => {
  const f = await profileFixture(
    localeProfileDefinition(),
    [
      { id: "origin", title: "resume", position: "a", archived: false },
      { id: "equivalent", title: "résumé", position: "b", archived: false },
      { id: "exact-successor", title: "Changed", position: "c", archived: false },
    ],
    { viewerLocale: "en" },
  );
  try {
    const prepared = await f.prepare();
    const first = await f.engine.select({ binding: prepared.binding, plan: "all" });
    const retained = await f.engine.projectLeased({ selection: first.selection, fields: ["logical"] });
    try {
      const old = currentClass(f);
      await f.put("planner:000000", { id: "origin", title: "Changed", position: "a", archived: false });
      const selected = await f.engine.select({ binding: prepared.binding, plan: "all" });
      await unlink(old.path);
      await expect(
        f.engine.project({ selection: selected.selection, fields: ["logical", "draft"] }),
      ).rejects.toMatchObject({ code: "model_read_stale" });
      let next = await f.engine.select({ binding: prepared.binding, plan: "all" });
      const current = currentClass(f);
      expect(current.gen).not.toBe(old.gen);
      expect(
        f.store.idx.db
          .query<{ n: number }, [string]>("SELECT count(*) AS n FROM rm_dictionary_faults WHERE gen=?")
          .get(old.gen)?.n,
      ).toBeGreaterThan(0);
      await f.put("planner:000000", { id: "origin", title: "Alpha", position: "a", archived: false });
      next = await f.engine.select({ binding: prepared.binding, plan: "all" });
      await unlink(current.path);
      await expect(f.engine.project({ selection: next.selection, fields: ["draft"] })).rejects.toMatchObject({
        code: "model_read_stale",
      });
      expect(currentClass(f).gen).toBe(current.gen);
      expect(
        f.store.idx.db
          .query<{ available: number }, [string]>("SELECT available FROM rm_dictionaries WHERE key=?")
          .get(current.key)?.available,
      ).toBe(1);
    } finally {
      retained.close();
    }
    await prepared.close();
  } finally {
    await f.close();
  }
});

test("a real dictionary write failure propagates without mutating the source and can resume after repair", async () => {
  const f = await profileFixture(
    localeProfileDefinition(),
    [{ id: "one", title: "Ticket2", position: "a", archived: false }],
    { viewerLocale: "en" },
  );
  try {
    const prepared = await f.prepare();
    f.engine.storage.profiles.dictionary.initialize();
    const source = f.store.meta();
    f.store.idx.db.exec(
      "CREATE TEMP TRIGGER fail_dictionary_insert BEFORE INSERT ON rm_dictionary_nodes BEGIN SELECT RAISE(ABORT,'dictionary storage unavailable'); END",
    );
    try {
      await expect(f.engine.select({ binding: prepared.binding, plan: "all" })).rejects.toThrow(
        "dictionary storage unavailable",
      );
      expect(f.store.meta()).toEqual(source);
      expect(f.store.get("planner:000000")?.val.title).toBe("Ticket2");
    } finally {
      f.store.idx.db.exec("DROP TRIGGER fail_dictionary_insert");
    }
    const fresh = await f.engine.select({ binding: prepared.binding, plan: "all" });
    expect((await f.engine.project({ selection: fresh.selection, fields: ["title"] })).rows[0]?.fields.title).toBe(
      "Ticket2",
    );
    await prepared.close();
  } finally {
    await f.close();
  }
});

test("ordinary empty, NUL and independent UTF16 title units survive selected files and cold reopen", async () => {
  const titles = ["", "before\0after", "left\ud800right", "right\udfffleft"];
  const definition = localeProfileDefinition();
  definition.plans = { ...definition.plans, ids: { ...definition.plans.ids, fields: ["logical", "title"] } };
  const f = await profileFixture(
    definition,
    titles.map((title, i) => ({ id: String(i), title, position: String(i), archived: false })),
    { viewerLocale: "en" },
  );
  try {
    let prepared = await f.prepare();
    let selected = await f.engine.select({ binding: prepared.binding, plan: "ids" });
    expect(
      (await f.engine.project({ selection: selected.selection, fields: ["title"] })).rows.map(
        (row) => row.fields.title,
      ),
    ).toEqual(titles);
    await prepared.close();
    await f.reopen();
    prepared = await f.prepare();
    selected = await f.engine.select({ binding: prepared.binding, plan: "ids" });
    expect(
      (await f.engine.project({ selection: selected.selection, fields: ["title"] })).rows.map(
        (row) => row.fields.title,
      ),
    ).toEqual(titles);
    await prepared.close();
  } finally {
    await f.close();
  }
});

test("closing one context preserves a shared profile job still owned by another context", async () => {
  const definition = localeProfileDefinition();
  const f = await profileFixture(definition, [{ id: "one", title: "Ticket2", position: "a", archived: false }], {
    viewerLocale: "en",
  });
  try {
    const a = await f.engine.prepareRevision(
      definition,
      { parameters: { viewerLocale: "en", unrelated: "A" } },
      { admit: false },
    );
    const b = await f.engine.prepareRevision(
      definition,
      { parameters: { viewerLocale: "en", unrelated: "B" } },
      { admit: false },
    );
    const entered = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>();
    const original = ModelValueIO.prototype.publish;
    let blocked = false;
    const barrier = spyOn(ModelValueIO.prototype, "publish").mockImplementation(async function (
      this: ModelValueIO,
      ...args
    ) {
      if (!blocked) {
        blocked = true;
        entered.resolve();
        await release.promise;
      }
      return original.apply(this, args);
    });
    const first = f.engine.select({ binding: a.binding, plan: "all" }).then(
      () => undefined,
      (error: unknown) => error,
    );
    let settled = false;
    let second: ReturnType<typeof f.engine.select> | undefined;
    try {
      await entered.promise;
      second = f.engine.select({ binding: b.binding, plan: "all" });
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
    } finally {
      release.resolve();
      barrier.mockRestore();
    }
    const selected = await second!;
    expect(await first).toBeDefined();
    expect(
      (await f.engine.project({ selection: selected.selection, fields: ["logical"] })).rows[0]?.fields.logical,
    ).toBe("one");
    await b.close();
  } finally {
    await f.close();
  }
});
