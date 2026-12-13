import { expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import { readModelHostFixture } from "./read-models.fixture";

const definitions: RecordReadModelBundle = {
  id: "definitions",
  version: 1,
  models: { definition: { kinds: ["task"], fields: { body: { type: "object", path: [] } } } },
  plans: {
    all: {
      model: "definition",
      fields: ["body"],
      orderBy: [],
      summaries: { digest: { fingerprint: ["body"] } },
    },
  },
};

test("the actual manager projects current definition bodies from private immutable value files", async () => {
  const f = await readModelHostFixture();
  try {
    await f.configure(f.owner, [definitions]);
    const body = { id: "status", label: "Definition label", options: [{ id: "open", label: "Open" }] };
    await f.seed(f.owner, "status", body);
    const models = f.records.forReadModels(f.owner);
    const prepared = await models.prepare({ bundle: "definitions" });
    const selected = await models.select({ binding: prepared.binding, plan: "all" });
    expect((await models.project({ selection: selected.selection })).rows).toEqual([
      { id: "status", fields: { body } },
    ]);
    expect((await models.summarize({ selection: selected.selection, summary: "digest" })).count).toBe(1);
    await prepared.close();
  } finally {
    await f.close();
  }
});

test("equal value identities stay in each actual private Store while an unrelated owner retains a valid read", async () => {
  const f = await readModelHostFixture({ admitInitial: false });
  const a = { ...f.owner, space: { type: "private" as const, userId: "[origin,account-a]" } };
  const b = { ...f.owner, space: { type: "private" as const, userId: "[origin,account-b]" } };
  const body = { label: "private-copy-value" };
  const filesBelow = async (directory: string): Promise<string[]> => {
    const entries = await readdir(directory, { withFileTypes: true });
    return (
      await Promise.all(
        entries.map((entry) => {
          const path = join(directory, entry.name);
          return entry.isDirectory() ? filesBelow(path) : [path];
        }),
      )
    ).flat();
  };
  try {
    await f.configure(a, [definitions]);
    await f.configure(b, [definitions]);
    await f.seed(a, "same", body);
    await f.seed(b, "same", body);
    const am = f.records.forReadModels(a);
    const bm = f.records.forReadModels(b);
    const ap = await am.prepare({ bundle: "definitions" });
    const bp = await bm.prepare({ bundle: "definitions" });
    const bs = await bm.select({ binding: bp.binding, plan: "all" });
    const values: string[] = [];
    for (const path of await filesBelow(f.home))
      if (path.endsWith(".value") && (await readFile(path, "utf8")).includes("private-copy-value")) values.push(path);
    expect(values).toHaveLength(2);
    expect(new Set(values.map((path) => path.slice(0, path.lastIndexOf("/read-models/")))).size).toBe(2);
    await f.records
      .forOwner(a)
      .commit({ operationId: "change-a", edits: [{ id: "same", kind: "task", replace: { label: "Only A changed" } }] });
    expect((await bm.project({ selection: bs.selection })).rows).toEqual([{ id: "same", fields: { body } }]);
    await Promise.all([ap.close(), bp.close()]);
  } finally {
    await f.close();
  }
});
