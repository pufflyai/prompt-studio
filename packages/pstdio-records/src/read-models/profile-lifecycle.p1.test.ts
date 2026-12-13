import { expect, spyOn, test } from "bun:test";
import { access, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { dateProfileDefinition, localeProfileDefinition } from "./profile-definitions.fixture";
import { profileFixture } from "./profiles.fixture";
import { ModelValueIO } from "./value-file-io";
import { ModelValueFiles } from "./value-files";

const representative = (f: Awaited<ReturnType<typeof profileFixture>>) => {
  const row = f.store.idx.db
    .query<{ gen: string; sha256: string }, []>(
      "SELECT gen,sha256 FROM rm_dictionary_nodes WHERE uses>0 ORDER BY gen,id LIMIT 1",
    )
    .get();
  if (!row) throw new Error("A current locale class is required");
  return { ...row, path: join(f.root, row.sha256.slice(0, 2), `${row.sha256}.value`) };
};

test("same-owner contexts retain shared locale classes until the final actual root is released", async () => {
  const definition = localeProfileDefinition();
  const f = await profileFixture(definition, [{ id: "one", title: "Résumé", position: "a", archived: false }], {
    viewerLocale: "en",
  });
  try {
    const a = await f.engine.prepare({ bundle: definition.id, parameters: { viewerLocale: "en", unrelated: "A" } });
    const aRead = await f.engine.select({ binding: a.binding, plan: "all" });
    await f.engine.project({ selection: aRead.selection, fields: ["logical", "title"] });
    const file = representative(f);
    const b = await f.engine.prepare({ bundle: definition.id, parameters: { viewerLocale: "en", unrelated: "B" } });
    const bRead = await f.engine.select({ binding: b.binding, plan: "all" });
    await a.close();
    await f.engine.collectValues();
    expect((await f.engine.project({ selection: bRead.selection, fields: ["title"] })).rows[0]?.fields.title).toBe(
      "Résumé",
    );
    await access(file.path);
    f.engine.setBundles([]);
    await f.engine.reconcileCatalog(() => {});
    await b.close();
    await f.engine.collectValues();
    await expect(access(file.path)).rejects.toMatchObject({ code: "ENOENT" });
    expect(f.store.get("planner:000000")?.val.title).toBe("Résumé");
  } finally {
    await f.close();
  }
});

test("lost historical class bytes rebuild from current titles without changing source or unrelated read tokens", async () => {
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
    const old = representative(f);
    const bytes = await readFile(old.path);
    await f.put("planner:000000", { id: "origin", title: "Changed", position: "a", archived: false });
    selected = await f.engine.select({ binding: prepared.binding, plan: "all" });
    await f.engine.project({ selection: selected.selection, fields: ["logical"] });
    await f.engine.collectValues();
    expect(await readFile(old.path)).toEqual(bytes);
    const scalar = await f.engine.select({ binding: prepared.binding, plan: "ids" });
    const source = f.store.meta();
    await unlink(old.path);
    await expect(
      f.engine.project({ selection: selected.selection, fields: ["logical", "title", "draft"] }),
    ).rejects.toMatchObject({ code: "model_read_stale" });
    await expect(f.engine.validate({ at: scalar.at })).resolves.toBeUndefined();
    expect(f.store.meta()).toEqual(source);
    const replacement = await f.engine.select({ binding: prepared.binding, plan: "all" });
    expect((await f.engine.project({ selection: replacement.selection })).rows.map((row) => row.fields.title)).toEqual([
      "Changed",
      "résumé",
    ]);
    await f.engine.collectValues();
    expect(
      f.store.idx.db
        .query<{ n: number }, [string]>("SELECT count(*) AS n FROM rm_dictionary_nodes WHERE gen=?")
        .get(old.gen)?.n,
    ).toBe(0);
    expect(f.store.get("planner:000001")?.val.title).toBe("résumé");
    await prepared.close();
  } finally {
    await f.close();
  }
});

test("lazy date parts add witnesses against the original scalar read without preparing text early", async () => {
  const f = await profileFixture(dateProfileDefinition(), [{ id: "one", position: "a", createdAt: "2026-03-08" }], {
    dateViewer: { locale: "en-GB", timeZone: "America/New_York" },
  });
  try {
    const prepared = await f.prepare();
    const scalar = await f.engine.select({ binding: prepared.binding, plan: "ids" });
    expect((await f.engine.project({ selection: scalar.selection })).rows[0]?.fields.logical).toBe("one");
    const day = await f.engine.select({ binding: prepared.binding, plan: "all", at: scalar.at });
    expect((await f.engine.project({ selection: day.selection })).rows[0]?.fields.day).toBe(20260308);
    expect(
      f.store.idx.db.query<{ n: number }, []>("SELECT count(*) AS n FROM rm_value_refs WHERE field='text'").get()?.n,
    ).toBe(0);
    const text = await f.engine.select({ binding: prepared.binding, plan: "text", at: scalar.at });
    const page = await f.engine.project({ selection: text.selection });
    expect(page.at).toBe(scalar.at);
    expect(page.rows[0]?.fields.text).toBe("08/03/2026");
    await prepared.close();
  } finally {
    await f.close();
  }
});

test("source changes during lazy date file preparation cannot refresh an existing read", async () => {
  const f = await profileFixture(dateProfileDefinition(), [{ id: "one", position: "a", createdAt: "2026-03-08" }], {
    dateViewer: { locale: "en-GB", timeZone: "UTC" },
  });
  try {
    const prepared = await f.prepare();
    const scalar = await f.engine.select({ binding: prepared.binding, plan: "ids" });
    const text = await f.engine.select({ binding: prepared.binding, plan: "text", at: scalar.at });
    const entered = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>();
    const publish = ModelValueIO.prototype.publish;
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
      return publish.apply(this, args);
    });
    const reading = f.engine.project({ selection: text.selection });
    const outcome = reading.then(
      () => undefined,
      (error: unknown) => error,
    );
    try {
      await entered.promise;
      await f.put("planner:000000", { id: "one", position: "a", createdAt: "2026-03-09" });
      release.resolve();
      expect(await outcome).toMatchObject({ code: "model_read_stale" });
    } finally {
      release.resolve();
      barrier.mockRestore();
    }
    const fresh = await f.engine.select({ binding: prepared.binding, plan: "text" });
    expect((await f.engine.project({ selection: fresh.selection })).rows[0]?.fields.text).toBe("09/03/2026");
    await prepared.close();
  } finally {
    await f.close();
  }
});

test("closing during a real representative lease drains the reservation and permits a cold reopen", async () => {
  const f = await profileFixture(
    localeProfileDefinition(),
    [
      { id: "ten", title: "Ticket10", position: "a", archived: false },
      { id: "two", title: "Ticket2", position: "b", archived: false },
    ],
    { viewerLocale: "en" },
  );
  try {
    const prepared = await f.prepare();
    const entered = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>();
    const lease = ModelValueFiles.prototype.lease;
    let blocked = false;
    const barrier = spyOn(ModelValueFiles.prototype, "lease").mockImplementation(async function (
      this: ModelValueFiles,
      ref,
      signal,
    ) {
      const current = await lease.call(this, ref, signal);
      if (blocked) return current;
      blocked = true;
      const aborted = Promise.withResolvers<never>();
      const abort = () => aborted.reject(signal?.reason ?? new DOMException("Closed", "AbortError"));
      signal?.addEventListener("abort", abort, { once: true });
      entered.resolve();
      try {
        await Promise.race([release.promise, aborted.promise]);
        return current;
      } catch (error) {
        current.close();
        throw error;
      } finally {
        signal?.removeEventListener("abort", abort);
      }
    });
    const selecting = f.engine.select({ binding: prepared.binding, plan: "all" });
    const outcome = selecting.then(
      () => undefined,
      (error: unknown) => error,
    );
    try {
      await entered.promise;
      await f.engine.close();
      expect(await outcome).toBeDefined();
    } finally {
      release.resolve();
      barrier.mockRestore();
    }
    await f.reopen();
    const fresh = await f.select();
    expect((await f.engine.project({ selection: fresh.selection })).rows.map((row) => row.fields.logical)).toEqual([
      "two",
      "ten",
    ]);
    await fresh.close();
  } finally {
    await f.close();
  }
});
