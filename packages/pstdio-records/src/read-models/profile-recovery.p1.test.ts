import { expect, spyOn, test } from "bun:test";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { localeProfileDefinition } from "./profile-definitions.fixture";
import { profileFixture } from "./profiles.fixture";
import { ModelValueIO } from "./value-file-io";

const classHead = (f: Awaited<ReturnType<typeof profileFixture>>) => {
  const row = f.store.idx.db
    .query<{ key: string; gen: string; health: number; sha256: string }, []>(
      `SELECT h.key,h.gen,h.health,n.sha256 FROM rm_dictionaries h JOIN rm_dictionary_nodes n ON n.gen=h.gen
     WHERE n.uses>0 ORDER BY n.id LIMIT 1`,
    )
    .get();
  if (!row) throw new Error("A current class is required");
  return { ...row, path: join(f.root, row.sha256.slice(0, 2), `${row.sha256}.value`) };
};

const currentHead = (f: Awaited<ReturnType<typeof profileFixture>>, key: string) =>
  f.store.idx.db
    .query<{ gen: string; health: number; available: number }, [string]>(
      "SELECT gen,health,available FROM rm_dictionaries WHERE key=?",
    )
    .get(key)!;

test("a current exact-byte title repairs its immutable class without changing the generation", async () => {
  const f = await profileFixture(
    localeProfileDefinition(),
    [
      { id: "origin", title: "resume", position: "a", archived: false },
      { id: "equivalent", title: "résumé", position: "b", archived: false },
      { id: "exact", title: "resume", position: "c", archived: false },
    ],
    { viewerLocale: "en" },
  );
  try {
    const prepared = await f.prepare();
    let selected = await f.engine.select({ binding: prepared.binding, plan: "all" });
    await f.engine.project({ selection: selected.selection, fields: ["logical"] });
    const old = classHead(f);
    await f.put("planner:000000", { id: "origin", title: "Changed", position: "a", archived: false });
    selected = await f.engine.select({ binding: prepared.binding, plan: "all" });
    await f.engine.project({ selection: selected.selection, fields: ["logical"] });
    const source = f.store.meta();
    await fs.unlink(old.path);
    const error = await f.engine.project({ selection: selected.selection, fields: ["title", "draft"] }).then(
      () => undefined,
      (failure: unknown) => failure,
    );
    expect(error).toMatchObject({ code: "model_read_stale" });
    expect(currentHead(f, old.key).gen).toBe(old.gen);
    expect(currentHead(f, old.key).health).toBeGreaterThan(old.health);
    expect(currentHead(f, old.key).available).toBe(1);
    expect(f.store.meta()).toEqual(source);
    const fresh = await f.engine.select({ binding: prepared.binding, plan: "all" });
    expect(
      (await f.engine.project({ selection: fresh.selection, fields: ["title"] })).rows.map((row) => row.fields.title),
    ).toEqual(["Changed", "résumé", "resume"]);
    await prepared.close();
  } finally {
    await f.close();
  }
});

test("an independently owned prepared file can restore a class whose original bytes are absent from current items", async () => {
  const f = await profileFixture(
    localeProfileDefinition(),
    [
      { id: "origin", title: "resume", position: "a", archived: false },
      { id: "equivalent", title: "résumé", position: "b", archived: false },
    ],
    { viewerLocale: "en" },
  );
  try {
    const prepared = await f.prepare();
    let selected = await f.engine.select({ binding: prepared.binding, plan: "all" });
    await f.engine.project({ selection: selected.selection, fields: ["logical"] });
    const old = classHead(f);
    await f.put("planner:000000", { id: "origin", title: "Changed", position: "a", archived: false });
    selected = await f.engine.select({ binding: prepared.binding, plan: "all" });
    await f.engine.project({ selection: selected.selection, fields: ["logical"] });
    await fs.unlink(old.path);
    const entered = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>();
    const link = fs.link;
    let blocked = false;
    const barrier = spyOn(fs, "link").mockImplementation(async (source, target) => {
      if (!blocked && String(target) === old.path) {
        blocked = true;
        entered.resolve();
        await release.promise;
      }
      return link(source, target);
    });
    const producing = f.engine.storage.values.prepareValue("resume");
    const produced = producing.then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
    let publicationFailure: unknown;
    try {
      await Promise.race([
        entered.promise,
        producing.then(() => {
          throw new Error("The real file publication did not remain pending");
        }),
      ]);
      const error = await f.engine.project({ selection: selected.selection, fields: ["title", "draft"] }).then(
        () => undefined,
        (failure: unknown) => failure,
      );
      expect(error).toMatchObject({ code: "model_read_stale" });
      expect(currentHead(f, old.key).gen).toBe(old.gen);
      expect(currentHead(f, old.key).available).toBe(1);
    } finally {
      release.resolve();
      barrier.mockRestore();
      const result = await produced;
      if ("value" in result) result.value.close();
      else publicationFailure = result.error;
    }
    if (publicationFailure) throw publicationFailure;
    expect(f.store.get("planner:000000")?.val.title).toBe("Changed");
    expect(f.store.get("planner:000001")?.val.title).toBe("résumé");
    await prepared.close();
  } finally {
    await f.close();
  }
});

test("cancelled current-source shadow preparation remains private and resumes correctly after reopen", async () => {
  const f = await profileFixture(
    localeProfileDefinition(),
    [
      { id: "origin", title: "resume", position: "a", archived: false },
      { id: "equivalent", title: "résumé", position: "b", archived: false },
    ],
    { viewerLocale: "en" },
  );
  try {
    const prepared = await f.prepare();
    let selected = await f.engine.select({ binding: prepared.binding, plan: "all" });
    const old = classHead(f);
    await f.put("planner:000000", { id: "origin", title: "Changed", position: "a", archived: false });
    selected = await f.engine.select({ binding: prepared.binding, plan: "all" });
    const source = f.store.meta();
    await fs.unlink(old.path);
    const entered = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>();
    const original = ModelValueIO.prototype.publish;
    let blocked = false;
    const barrier = spyOn(ModelValueIO.prototype, "publish").mockImplementation(async function (
      this: ModelValueIO,
      ...args
    ) {
      const head = f.store.idx.db
        .query<{ pending: string | null }, [string]>("SELECT pending FROM rm_dictionaries WHERE key=?")
        .get(old.key);
      if (!blocked && head?.pending) {
        blocked = true;
        entered.resolve();
        await release.promise;
      }
      return original.apply(this, args);
    });
    const abort = new AbortController();
    const reason = new Error("Ordinary profile caller cancelled");
    const reading = f.engine
      .project({ selection: selected.selection, fields: ["logical", "draft"] }, { signal: abort.signal })
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    try {
      await entered.promise;
      abort.abort(reason);
      expect(await reading).toBe(reason);
      expect(f.store.meta()).toEqual(source);
    } finally {
      release.resolve();
      barrier.mockRestore();
    }
    await f.reopen();
    const fresh = await f.select();
    expect((await f.engine.project({ selection: fresh.selection })).rows.map((row) => row.fields.title)).toEqual([
      "Changed",
      "résumé",
    ]);
    expect(f.store.meta()).toEqual(source);
    await fresh.close();
  } finally {
    await f.close();
  }
});
