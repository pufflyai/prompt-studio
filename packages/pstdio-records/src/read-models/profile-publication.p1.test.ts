import { expect, spyOn, test } from "bun:test";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { ComparisonState } from "./comparison-state";
import { ModelFileBuilder } from "./file-builder";
import { localeProfileDefinition } from "./profile-definitions.fixture";
import { profileFixture } from "./profiles.fixture";
import { ModelValueStore } from "./value-store";

test("a ready layout cannot publish a pending generation while another layout's recorded fault awaits repair", async () => {
  const f = await profileFixture(
    localeProfileDefinition(),
    [
      { id: "origin", title: "resume", position: "a", archived: false },
      { id: "equivalent", title: "résumé", position: "b", archived: false },
      { id: "last", title: "Zed", position: "c", archived: false },
    ],
    { viewerLocale: "en" },
  );
  try {
    const prepared = await f.prepare();
    await f.engine.select({ binding: prepared.binding, plan: "all" });
    const initial = f.store.idx.db
      .query<{ key: string; sha256: string }, []>(
        "SELECT h.key,n.sha256 FROM rm_dictionaries h JOIN rm_dictionary_nodes n ON n.gen=h.gen ORDER BY n.id LIMIT 1",
      )
      .get()!;
    await f.put("planner:000000", { id: "origin", title: "Changed", position: "a", archived: false });
    const scalar = await f.engine.select({ binding: prepared.binding, plan: "ids" });
    const selected = await f.engine.select({ binding: prepared.binding, plan: "all", at: scalar.at });
    const source = f.store.meta();
    await unlink(join(f.root, initial.sha256.slice(0, 2), `${initial.sha256}.value`));
    const faultHeld = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>(),
      publishing = Promise.withResolvers<void>();
    let shadow: string | undefined;
    let second: Promise<unknown> | undefined;
    const recover = ModelValueStore.prototype.recoverPreparation;
    const pausedRepair = spyOn(ModelValueStore.prototype, "recoverPreparation").mockImplementation(async function (
      this: ModelValueStore,
      ...args
    ) {
      const head = f.engine.storage.profiles.dictionary.head(initial.key);
      if (
        shadow &&
        head?.pending === shadow &&
        f.store.idx.db
          .query("SELECT 1 FROM rm_dictionary_faults WHERE key=? AND gen=? LIMIT 1")
          .get(initial.key, shadow)
      ) {
        faultHeld.resolve();
        await release.promise;
      }
      return recover.apply(this, args);
    });
    const step = ModelFileBuilder.prototype.step;
    const readyLayout = spyOn(ModelFileBuilder.prototype, "step").mockImplementation(async function (
      this: ModelFileBuilder,
      ...args
    ) {
      const ready = await step.apply(this, args);
      const head = f.engine.storage.profiles.dictionary.head(initial.key);
      if (ready && !shadow && head?.pending) {
        shadow = head.pending;
        const node = f.engine.storage.profiles.dictionary.node(
          shadow,
          f.engine.storage.profiles.dictionary.generation(shadow).root,
        )!;
        await unlink(join(f.root, node.sha256.slice(0, 2), `${node.sha256}.value`));
        second = f.engine.select({ binding: prepared.binding, plan: "all", at: scalar.at }).then(
          (value) => value,
          (error: unknown) => error,
        );
        await faultHeld.promise;
      }
      return ready;
    });
    const activate = ComparisonState.prototype.activate;
    const finalPublication = spyOn(ComparisonState.prototype, "activate").mockImplementation(function (
      this: ComparisonState,
      key,
      gen,
    ) {
      try {
        return activate.call(this, key, gen);
      } finally {
        if (shadow && gen === shadow) publishing.resolve();
      }
    });
    const first = f.engine.project({ selection: selected.selection, fields: ["logical"] }).then(
      () => undefined,
      (error: unknown) => error,
    );
    try {
      await publishing.promise;
      const head = f.engine.storage.profiles.dictionary.head(initial.key)!;
      expect(head.available).toBe(0);
      expect(head.pending).toBe(shadow!);
      expect(
        f.store.idx.db
          .query("SELECT 1 FROM rm_dictionary_faults WHERE key=? AND gen=? LIMIT 1")
          .get(initial.key, shadow!),
      ).not.toBeNull();
      expect(f.store.meta()).toEqual(source);
    } finally {
      const closing = f.engine.close();
      release.resolve();
      await closing;
      await first;
      await second;
      pausedRepair.mockRestore();
      readyLayout.mockRestore();
      finalPublication.mockRestore();
    }
    await f.reopen();
    const fresh = await f.select();
    expect((await f.engine.project({ selection: fresh.selection })).rows.map((row) => row.fields.title)).toEqual([
      "Changed",
      "résumé",
      "Zed",
    ]);
    await fresh.close();
  } finally {
    await f.close();
  }
});
