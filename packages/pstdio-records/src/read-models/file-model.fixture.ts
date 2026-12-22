import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyRecord } from "../core/merge";
import type { JsonObject } from "../core/types";
import { openStore } from "../store/store";
import { ReadModelEngine } from "./engine";
import type { ModelBundle } from "./types";

export const definitionModel: ModelBundle = {
  id: "definitions",
  version: 1,
  models: {
    definition: {
      kinds: ["planner/definition"],
      fields: {
        logical: { type: "string", role: "key", path: ["id"] },
        position: { type: "number", path: ["position"] },
        body: { type: "object", path: ["body"] },
        title: { type: "string", path: ["title"] },
        choices: { type: "array", path: ["choices"] },
      },
    },
  },
  plans: {
    all: {
      model: "definition",
      fields: ["logical", "body", "title", "choices"],
      orderBy: [{ field: "position", direction: "asc" }],
      summaries: { digest: { fingerprint: ["body", "title", "choices"] } },
    },
  },
};

/** Real canonical Store, derived SQLite metadata, and a private owner-bound file root. */
export const fileModelFixture = async (rows: JsonObject[] = []) => {
  const home = await mkdtemp(join(tmpdir(), "records-model-values-"));
  const path = join(home, "records.db");
  const root = join(`${path}.values`, "read-models", "planner");
  const schema = { "planner/definition": {} };
  let store = openStore({ path, schema });
  const createEngine = () =>
    new ReadModelEngine({ store, owner: "planner", bundles: [definitionModel], valueRoot: root });
  let engine = createEngine();
  const put = async (id: string, value: JsonObject) => {
    store.commit({ puts: [{ ...emptyRecord(id, "planner/definition"), val: value }] });
    await store.durable();
  };
  for (let start = 0; start < rows.length; start += 200) {
    store.commit({
      puts: rows.slice(start, start + 200).map((value, index) => ({
        ...emptyRecord(`planner:${String(start + index).padStart(6, "0")}`, "planner/definition"),
        val: value,
      })),
    });
    await store.durable();
  }
  return {
    home,
    root,
    get store() {
      return store;
    },
    get engine() {
      return engine;
    },
    put,
    prepare: () => engine.prepare({ bundle: "definitions" }),
    async select() {
      const prepared = await engine.prepare({ bundle: "definitions" });
      const selected = await engine.select({ binding: prepared.binding, plan: "all" });
      return { ...selected, close: prepared.close };
    },
    valuePath(item: string, field: string) {
      const row = store.idx.db
        .query<{ sha256: string }, [string, string]>("SELECT sha256 FROM rm_value_refs WHERE item=? AND field=?")
        .get(item, field);
      if (!row) throw new Error("The selected value has no immutable file");
      return join(root, row.sha256.slice(0, 2), `${row.sha256}.value`);
    },
    async reopen() {
      await engine.close();
      store.close();
      store = openStore({ path, schema });
      engine = createEngine();
    },
    async close() {
      try {
        await engine.close();
      } finally {
        store.close();
        await rm(home, { recursive: true, force: true });
      }
    },
  };
};
